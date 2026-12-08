# AUDIT.md — аудит CPCalculator / SCB Light перед переходом на MAISTRO

Дата аудиту: 2026-12-08
Аудитована версія: `main` @ `0f929dd` (Merge PR #28, 2026-10-10)
Резервна гілка: `backup/pre-maistro-2026-12-08` (той самий коміт, запушена в origin)
Робоча гілка: `feature/maistro-v2`

Усі висновки нижче перевірені командами в репозиторії (вказано, чим саме). Те, що перевірити не вдалося, позначено окремо.

---

## 1. Загальна картина

| Параметр | Значення |
|---|---|
| Тип | SPA (single-page app), Vite 5 + React 18 + TypeScript 5 + Tailwind 3 |
| Маршрутизація | react-router-dom 6, ~35 маршрутів, lazy-завантаження сторінок |
| Дані | Supabase (проєкт `dnqudrucyypmfuskyfjw`): Auth, Postgres, Storage, Edge Functions (Deno) |
| AI | OpenAI `gpt-4o-mini` лише в Edge Function `recognize-receipt` (розпізнавання чеків) |
| OCR офлайн | tesseract.js у браузері (fallback) |
| Оплата | Stripe через Edge Functions `create-checkout-session`, `stripe-webhook`, `cancel-subscription`, `subscription-status` |
| Хостинг | Vercel (`vercel.json`: SPA rewrites + cache headers) |
| CI | GitHub Actions `Build`: `npm ci` → перевірка наявності `Din5008InvoiceDocument.tsx` → `npm run build` |
| PWA | `public/sw.js` + `manifest.json`, власна логіка примусового оновлення (`registerServiceWorker.ts`) |
| Розмір | ~312 файлів без `node_modules`, ~34 000 рядків TS/TSX у `src/pages` + `src/lib`; `languages.ts` — 5 785 рядків |
| Репозиторій | **публічний** на GitHub |
| Гілки | `main` + 31 гілка `cursor/*` (злиті/старі гілки автоматичного агента) |

Розділи застосунку: Головна, Калькулятор, Об'єкти (projects) з роботами/витратами/передоплатами, Клієнти, Рахунки (invoices, DIN 5008, часткові оплати, імпорт PDF), Чеки (scan/receipts), Витрати, Платежі, Прайси (каталог цін), PDF-редактор (TipTap), Чат спільноти, Контакт, Кабінет власника (`/owner`), Налаштування/профіль компанії, Paywall.

## 2. Збірка, типи, CI

| Перевірка | Команда | Результат |
|---|---|---|
| Встановлення | `npm ci` | ✅ успішно |
| Production build | `npm run build` | ✅ успішно за ~17 с; попередження: чанк `index-*.js` = **1.16 MB** (370 KB gzip), `pdf-vendor` = 586 KB |
| TypeScript | `npx tsc --noEmit` | ❌ **64 помилки** (build їх не бачить, бо Vite не перевіряє типи) |
| ESLint | — | ❌ відсутній (немає конфігурації і залежності) |
| Тести | — | ❌ немає тест-раннера; є 7 скриптів `scripts/verify-*.mts`, які в CI не запускаються |
| GitHub Actions | `gh api .../actions/runs` | ✅ останні 15 запусків успішні; за всю історію **4 невдалих** запуски (2026-10-07, `main` і `cursor/invoice-preview-routes-2ffd`), усі впали на кроці `npm ci`; наступні запуски того ж дня пройшли — тобто помилка була тимчасовою (lock-файл/мережа) і зараз **не відтворюється** |

### 2.1 Найважливіші помилки TypeScript (реальні баги, а не стиль)
- **`src/pages/Invoices.tsx:517, 647, 824` — `Clock` не імпортовано.** У рантаймі це `ReferenceError` → сторінка рахунків падає в ErrorBoundary, щойно показується індикатор розбору/статусу з іконкою `Clock`. Реальний баг у production.
- `src/lib/pdf/workspaceStore.ts:13` — імпорт `../store/usePdfStore` веде в неіснуючий шлях (`src/lib/store`). Файл ніде не імпортується, тобто це мертвий код.
- `src/pages/ScanReceipt.tsx:929` — Supabase повертає `clients` як масив, а функція очікує об'єкт → ім'я клієнта не підставляється.
- `src/pages/ProjectDetail.tsx:1312` — компонент статусу отримує `children`, яких не приймає → текст статусу може не відображатися.
- Відсутній `src/vite-env.d.ts` → 10 помилок `import.meta.env`.
- 18 невикористаних змінних/імпортів (TS6133), 14 помилок типів іконок lucide (несумісний тип у `BottomNav`, `TopNav`, `QuickActionsBar`).

### 2.2 Скрипти перевірки (`npx tsx scripts/verify-*.mts`)
| Скрипт | Результат |
|---|---|
| verify-calculator | ✅ пройдено |
| verify-home-money | ✅ пройдено |
| verify-project-metrics | ✅ пройдено |
| verify-price-catalog | ✅ виконується (друкує каталог) |
| verify-pdf-cyrillic | ✅ PDF з кирилицею генерується |
| verify-invoice-import | ❌ 70 OK / **2 FAIL** — відсутні фікстури (`Presupuesto`, `Elda`) у репозиторії |
| verify-receipt-normalize | ❌ **2 FAIL** — нормалізація категорій: `category → other`, `groceries alias → other` (очікувалось `food`) |

## 3. Калькулятори та формули

- `src/lib/calculator.ts` (61 рядок): обчислення виразів у полях (`200*10%`, дужки). Використовує `Function(...)` після перевірки регулярним виразом `^[\d+\-*/().]+$`. Ін'єкція коду неможлива при цьому фільтрі, але `Function` блокує жорсткий CSP і його варто замінити на власний парсер.
- `src/lib/calcTemplates.ts`: 7 шаблонів (штукатурка, фарбування, гіпсокартон, плитка, демонтаж, електрика, сантехніка) — це **«кількість × ціна»** з одиницею (`m²`, `m`, `шт`, `год`, …). Користувацькі шаблони зберігаються в `localStorage`.
- `src/lib/priceCatalog.ts` + `src/data/priceCatalogSeed.ts` (131 KB у бандлі) — каталог робіт і матеріалів по країнах; таблиці `works`, `materials`, `work_prices`, ... читаються публічно (це довідник, OK).
- `Calculator.tsx` (1 644 рядки): пошук роботи → кількість → ціна → підсумок → створення об'єкта/рахунку.

**Чого немає** (відносно ТЗ): розрахунку матеріалів (бетон м³, стяжка, плитка з запасом, кладка тощо), геометрії (площа/об'єм з розмірів), фото-аналізу, голосового вводу, AI-маршрутизатора. Тобто «універсальний калькулятор» ТЗ — нова функціональність, а не переробка.

**Фінансова точність:** гроші рахуються як JS `number` (float) з `toFixed`. Для ТЗ (етап 11, «точні десяткові значення») треба перейти на цілі центи або decimal-бібліотеку.

## 4. Supabase

### 4.1 Таблиці (з міграцій, 39 файлів)
`clients`, `invoices`, `invoice_items`, `invoice_payments`, `receipts`, `subscriptions`, `projects`, `project_work_items`, `project_expenses`, `project_prepayments`, `app_owners`, `user_app_meta`, `site_announcements`, `contact_threads`, `contact_messages`, `chat_rooms`, `chat_messages`, каталог: `works`, `materials`, `work_prices`, `material_prices`, `work_materials`, `suppliers`, `material_suppliers`, `price_countries`.

RLS увімкнено для **всіх** таблиць, створених у міграціях. Публічне читання (`USING (true)`) — лише для таблиць каталогу цін (довідник, прийнятно).

### 4.2 Розбіжність схеми (schema drift)
Код звертається до таблиць, яких **немає в міграціях**: `company_profile` (14 звернень), `expense_documents` (13), `expense_document_items` (3). Їх створено вручну в дашборді Supabase. Наслідки: неможливо відтворити базу з репозиторію, RLS цих таблиць не перевіряється в код-рев'ю. **Потрібно:** зняти дамп схеми з production (`supabase db dump --schema public`) — це потребує доступу власника.

### 4.2.1 Битий UUID у міграції (знайдено на етапі 5)
`20260928150000_community_chat.sql` містила UUID `a1000000-…-0000000000es/ua/in` (не hex). На чистій базі міграція падала, тож база не відтворювалась з репозиторію. Виправлено на `e5/a0/f0`; вставка йде з `ON CONFLICT (slug)`, тому production не зачіпає.

### 4.3 Підключення
- Клієнт: `src/lib/supabase.ts`, ключі з `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY`.
- **`.env.local` закомічено в git**, хоча він є в `.gitignore` (доданий раніше). Там лише URL і **anon**-ключ (перевірено декодуванням JWT: `role: anon`). Anon-ключ за задумом публічний, тож це не витік секрету, але файл треба прибрати з індексу. `service_role`, `sk_*`, `whsec_*` у коді **не знайдено**.
- Перевірити живе з'єднання з Supabase і Vercel з цього середовища **не вдалося**: мережевий проксі блокує `scblight.vercel.app` (HTTP 403 від проксі). README називає production-доменом `calculatorpc.com`.

## 5. Аудит безпеки

| # | Серйозність | Знахідка | Де |
|---|---|---|---|
| S1 | 🔴 Критично | **Фото чеків зберігаються в публічному бакеті** `scanned-documents` (`public = true`) і віддаються через `getPublicUrl`. Будь-хто з посиланням бачить чек; шляхи передбачувані. | міграція `20260325202527`, `ReceiptForm.tsx:549`, `scanSync.ts:21`, `projectsApi.ts:500`, `ReceiptScanReview.tsx:142` |
| S2 | 🔴 Критично | **Завантажені рахунки** (`uploaded-invoices`) теж у публічному бакеті. | міграція `20260402152013`, `Invoices.tsx:400` |
| S3 | 🟠 Високо | Бакет `invoice-pdfs` приватний, але код бере `getPublicUrl` → посилання не працює або PDF десь дублюється публічно. Потрібні підписані посилання. | `InvoiceView.tsx:117` |
| S4 | 🟠 Високо | Stripe webhook перевіряє підпис ✅, але **немає ідемпотентності** (event.id не зберігається), помилки `upsert` ігноруються, `user_id` береться з metadata без перевірки існування. | `supabase/functions/stripe-webhook` |
| S5 | 🟠 Високо | `recognize-receipt`: немає **обмеження частоти** і квот на користувача → один акаунт може спалити бюджет OpenAI. Приймає довільний `imageUrl` від клієнта (OpenAI завантажує будь-яку URL). Немає ліміту розміру зображення. | `supabase/functions/recognize-receipt` |
| S6 | 🟡 Середньо | CORS `Access-Control-Allow-Origin: *` на всіх функціях. | edge functions |
| S7 | 🟡 Середньо | 14 вразливостей залежностей (`npm audit --omit=dev`): 1 critical (`tar`, через `canvas`), 8 high (`xlsx` — **без виправлення** від npm, `dompurify`, `pdfjs-dist`, `react-router`, `ws`, ...). | `package.json` |
| S8 | 🟡 Середньо | `dangerouslySetInnerHTML` з HTML блоків документа (TipTap) без санітизації на рендері. | `UniversalDocumentEditor.tsx:672`, `PresentationPlayer.tsx:51` |
| S9 | 🟢 Низько | `company-logos` публічний — прийнятно для логотипу, але шлях має містити UUID власника. | |
| S10 | 🟢 Низько | `.env.local` у git (лише anon-ключ). | корінь |
| S11 | ℹ️ | Немає security-заголовків (CSP, HSTS, X-Frame-Options) у `vercel.json`. | `vercel.json` |

Ізоляцію даних між двома користувачами на живій базі **не тестовано** — немає тестової бази та облікових даних. Заплановано на етап 15/18.

## 6. Застарілий код, дублювання, залежності

**Дублювання:**
- Дві навігації `TopNav` + `MobileTopNav` + `BottomNav` + `QuickActionsBar`.
- `components/Card.tsx` і `components/ui/Card.tsx`.
- `public/sw.js` і `public/service-worker.js`.
- Два OCR-шляхи: `receiptOCR.ts` (tesseract) і `openaiReceiptOCR.ts`; два PDF-генератори (`pdfGenerator.ts`, `receiptPdfGenerator.ts`) + `projectPdf.ts`.
- `Invoices.tsx` (1 783 рядки), `ProjectDetail.tsx` (1 821), `Calculator.tsx` (1 644) — потрібна декомпозиція.

**Мертвий / разовий код:**
- `src/lib/pdf/workspaceStore.ts` (битий імпорт, не використовується).
- 6 Python-скриптів у корені (`add_*_translations.py`, `check_missing_keys.py`, `remove_duplicate_translations.py`) — разові утиліти для `languages.ts`.
- `OPTIMIZATION_SUMMARY.md`, `PRODUCTION_OPTIMIZATIONS.md` — застарілі нотатки.
- 31 гілка `cursor/*` на GitHub (видаляти не буду без згоди власника).

**Важкі залежності з малим використанням:**
- `framer-motion` (17 файлів) — ТЗ вимагає «без зайвих анімацій»; кандидат на видалення.
- `tesseract.js` (3 файли) — важкий; після переходу на серверне розпізнавання можна прибрати.
- `xlsx` (1 файл) — вразливий без виправлення; замінити на `exceljs` або власний CSV/XLSX-експорт.
- `html2canvas`, `zustand` — по 1 використанню.
- `@tiptap/*` (13 пакетів) — лише для PDF-редактора.

**i18n:** `languages.ts` — 5 785 рядків в одному файлі, мови: перевіряється на етапі 17.

## 7. Рішення щодо стеку (вхід до етапу 2)

ТЗ дозволяє React **або** Next.js. Існуючий стек (Vite + React + TS + Tailwind + Supabase + Stripe + Vercel + PWA) вже відповідає ТЗ, крім серверної частини для OpenAI — вона є у вигляді Supabase Edge Functions. Рекомендація: **залишити Vite + React**, а серверну логіку (AI-маршрутизатор, ліміти, webhooks) тримати в Supabase Edge Functions. Перехід на Next.js означав би переписування всіх 35 маршрутів без виграшу для PWA-застосунку за логіном. Обґрунтування — в ARCHITECTURE.md (етап 2).

## 8. Що потрібно від власника (блокери, не терміново)

1. Доступ до **окремої тестової бази Supabase** (новий проєкт) — для міграцій і тестів ізоляції користувачів. Production-базу не чіпаю.
2. Дамп схеми production (`company_profile`, `expense_documents`, `expense_document_items`) або доступ на читання схеми.
3. Пізніше: тестові ключі Stripe та ключ OpenAI для тестового середовища.

## 9. План першочергових виправлень (на `feature/maistro-v2`)

1. ✅ (етап 1) Імпорт `Clock` в `Invoices.tsx`, `src/vite-env.d.ts`.
2. Приватні бакети для чеків/рахунків + підписані посилання + міграція наявних файлів (потребує погодження, бо змінює production-сховище).
3. ESLint + `tsc --noEmit` + verify-скрипти в CI.
4. Rate limit / квоти для AI-функцій, ідемпотентність webhook.
5. Далі — за ROADMAP етапів 2–20.
