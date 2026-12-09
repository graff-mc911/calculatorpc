# ARCHITECTURE.md — MAISTRO (Smart Work)

Статус: оновлено на етапі 20, 2026-12-08. Розділи 1–7 — рішення етапу 2; розділ 8 — як реалізовано фактично.

## 1. Рішення щодо стеку

| Шар | Технологія | Чому |
|---|---|---|
| Клієнт | **Vite + React 18 + TypeScript + Tailwind** (залишаємо) | Уже працює в production, 35 маршрутів. Застосунок живе за логіном, SEO не потрібне, тому SSR з Next.js нічого не дає, а міграція = переписування всього. |
| PWA | `manifest.json` + іконки; service worker навмисно не кешує (див. DEPLOYMENT.md) | встановлення працює; офлайн-режиму немає |
| Сервер | **Supabase Edge Functions (Deno)** | секрети (OpenAI, Stripe) живуть лише тут; поряд з базою; без окремого бекенду |
| БД | Supabase Postgres + **RLS на кожній приватній таблиці** | ізоляція даних на рівні бази, а не лише коду |
| Файли | Supabase Storage, **лише приватні бакети** + підписані посилання з коротким TTL | (зараз частина бакетів публічна — див. AUDIT S1/S2) |
| Авторизація | Supabase Auth (email, Google, Apple, MFA TOTP) | |
| Оплата | Stripe Checkout + Customer Portal + webhook з ідемпотентністю | |
| AI | OpenAI через **один** серверний модуль `ai-router` | модель і провайдер задаються конфігом |
| Хостинг | **ChatGPT Sites** (гілка `feature/maistro-sites`): статичний SPA + мінімальний Worker (`sites/handler.mjs`) для заголовків і маршрутів; Supabase — дані й серверні функції. Vercel — лише до підтвердження нового сайту | MIGRATION_PLAN.md, SITES_DEPLOY.md |
| CI | GitHub Actions: typecheck → ESLint → тести → build | з етапу 2 |

Мікросервісів немає: один SPA + набір Edge Functions + одна база.

## 2. Структура коду (цільова)

```
src/
  app/            маршрути, layout, 5-вкладкова навігація
  core/           ЧИСТИЙ детермінований TypeScript без React і мережі
    money.ts        гроші в цілих центах (bigint/number cents), округлення, валюти
    calc/           формули робіт: стяжка, бетон, плитка, кладка, фарбування...
    finance/        дохід/витрати/податки, агрегати за періодами
  features/       модулі UI за розділами
    home/ projects/ calculator/ finance/ profile/
  lib/            інтеграції: supabase-клієнт, storage, share, pdf/xlsx
  i18n/           словники по мовах (розбити поточний languages.ts)
supabase/
  migrations/     єдине джерело правди для схеми
  functions/
    _shared/        cors, auth, rate-limit, ai provider, валідація
    ai-router/      єдина точка входу до AI
    stripe-*/       оплата
scripts/verify-*.mts  тести чистої логіки (запускаються `npm test`)
```

Існуючі сторінки з `src/pages` переносяться у `features/` поступово: стару сторінку видаляємо лише після того, як заміна працює і перевірена (вимога ТЗ).

## 3. Інтелектуальне ядро (етап 5)

```
Клієнт ──(JWT)──► ai-router (Edge Function)
                     │ 1. перевірка JWT, підписки, квоти (ai_usage), rate limit
                     │ 2. класифікація режиму (calc / photo / materials / estimate /
                     │    price / receipt / document / consult / translate / finance)
                     │ 3. мінімізація персональних даних у промпті
                     │ 4. виклик провайдера через інтерфейс AiProvider (timeout, retry 1x)
                     │ 5. JSON Schema → серверна валідація відповіді
                     │ 6. запис ai_usage (токени, вартість, режим) — без вмісту запиту
                     ▼
                  структурована відповідь { needs: [...уточнення], result?: {...} }
```

Правила:
- **Арифметику AI не рахує.** AI повертає тип роботи, розміри, які вказав користувач, і чого бракує. Кількості, запас, вартість рахує `src/core/calc` детерміновано.
- Якщо розміру немає, AI повертає `needs`, а не вигадане число. Кожне значення має позначку `source: user | ai_estimate`.
- Модель задається змінною `AI_MODEL`; провайдер — реалізацією `AiProvider`. Зміна моделі не чіпає клієнт.
- Ключ `OPENAI_API_KEY` існує лише в секретах Supabase.

## 4. Гроші та фінанси (етап 11)
- Усі суми зберігаються і рахуються в **цілих центах** (`numeric(14,2)` у БД, cents у TS). Float заборонено в нових модулях.
- Кожна витрата/платіж має одне джерело (`expenses`/`payments`) з унікальним ключем, щоб не рахувати двічі (наприклад, чек, прив'язаний до об'єкта, не потрапляє ще раз у «загальні витрати»).
- Розрізняємо: отримано (payments), виставлено (invoices), прогноз (estimates).
- Податкові ставки — у таблиці `tax_records`/правил з версіями і датами дії; без вигаданих ставок; звіти без перевірки мають статус «чернетка».

## 5. Навігація (етап 3)
5 вкладок: **Головна · Об'єкти · Калькулятор · Фінанси · Профіль**.
- Об'єкти → клієнти, календар, документи об'єкта, архів.
- Фінанси → доходи, витрати, чеки, рахунки, звіти.
- Профіль → компанія, реквізити, мова, тема, підписка, безпека, налаштування.

## 6. Безпека (коротко; деталі в SECURITY.md на етапі 15)
- RLS `owner_id = auth.uid()` на всіх приватних таблицях; `owner_id` ставиться тригером/дефолтом, клієнт його не задає.
- Edge Functions перевіряють JWT і ще раз власника запису (IDOR).
- Приватні бакети, шлях `{owner_id}/...`, політики storage за першим сегментом шляху.
- Ліміти: розмір/тип файлу, rate limit на AI і завантаження.

## 7. Якість
`npm run check` = `typecheck` + `lint` + `test` + `build` + бюджет розміру. GitHub Actions на `main`, `feature/**` і всіх PR додатково запускає тести бази (`db-test/`) і 13 e2e-сценаріїв. Див. TEST_REPORT.md.

## 8. Як реалізовано (стан на етап 20)

```
src/
  App.tsx           маршрути; рідко вживані сторінки — lazy (React.lazy), щоб перший завантаж був ~258 КБ
  core/             чиста логіка без React: money, calc (21 тип робіт), finance (книга в центах),
                    billing (доступ PRO), calendar, drawing, photo, projects, receipts, storage (підписані URL), export
  features/         нові модулі UI: ai, archive, auth, calculator, calendar, finance, objects, photos, profile
  pages/            старі сторінки (рахунки, клієнти, налаштування, Paywall…) — працюють, переносяться поступово
  i18n/             8 мов: ui.ts (інтерфейс), docs.ts (документи), locales.ts (автовизначення, Intl)
  contexts/         Auth, Language, Theme
  lib/              supabase-клієнт, signedUrl, share, PDF/XLSX, OCR-налаштування
supabase/
  migrations/       єдине джерело схеми; нові міграції 20261208100000…170000 лише додають
  manual/           SQL, що потребує погодження власника (приватні бакети)
  functions/        ai-router, recognize-receipt, create-checkout-session, billing-portal, stripe-webhook,
                    subscription-status, cancel-subscription, delete-account, owner-stats
    _shared/        cors, ai/*, receipt/*, billing/* — логіка без Deno API, тестується в npm test
scripts/            verify-*.mts (22), csp.mjs (генерує CSP у vercel.json), check-bundle.mjs, copy-ocr-assets.mjs
db-test/            Postgres 16 + шим Supabase: міграції, RLS, ізоляція двох користувачів, тест старої бази
e2e/                13 сценаріїв Playwright проти зібраного сайту з mock Supabase і production CSP
```

Відхилення від плану розділу 2: каталог `src/app/` не створено — маршрути лишились у `App.tsx`; старі сторінки з `src/pages` ще не всі перенесені у `features/` (ТЗ забороняє видаляти до перевіреної заміни). Серверні API — у API.md.

## 9. Хостинг ChatGPT Sites і масштабування (ТЗ MAISTRO.PRO, 2026-12-09)

**Хостинг.** Статичний SPA (`dist/client`) + невеликий Worker (`dist/server/index.js`, `sites/handler.mjs`):
заголовки безпеки, `index.html` для маршрутів застосунку, www → maistro.pro. Дані, Auth, файли й уся серверна
логіка лишаються в Supabase (Edge Functions); D1/R2 від Sites не використовуються. Деталі — `MIGRATION_PLAN.md`, `SITES_DEPLOY.md`.

**Гроші й ліміти.** `app_config` (налаштування власника) → `plan_quota_state()` (квоти клієнта) і
`ai_global_budget_state()` (загальний AI-бюджет). Edge Functions перевіряють їх до виклику OpenAI. Панель — вкладка «Економіка».

**Масштабування до 1 000 000 користувачів (етап 7):**

| Ризик | Рішення | Перевірка |
|---|---|---|
| Повні перегляди таблиць при JOIN/каскадах | індекс на кожному зовнішньому ключі (`20261209130000`) | `db-test/110_scaling` шукає FK без індексу |
| RLS рахує `auth.uid()` для кожного рядка | `(SELECT auth.uid())` — один раз на запит (`20261209130001`, правило лінтера Supabase `auth_rls_initplan`) | `110_scaling` + ізоляція `070` |
| Supabase віддає ≤ 1000 рядків і мовчки обрізає решту | `src/lib/paginate.ts`: читання сторінками по 1000 зі стабільним порядком (об'єкти, клієнти, рахунки, календар, файли; фінанси й архів уже так працювали); довгі списки id діляться по 150 | `verify-scaling` |
| Пікове навантаження на AI | слоти одночасних запитів: 40 на сервіс, 2 на клієнта (`app_config.ai_capacity`), протухання через 90 с; понад ліміт — 503 `busy` без виклику моделі | `110_scaling`, `verify-ai`, `verify-receipts` |
| Повтори після перевантаження | клієнт повторює лише `busy`/`ai_unavailable`, максимум 2 рази, ~1 с і ~3 с з випадковим зсувом; тайм-аути й ліміти не повторюються (щоб не платити двічі) | `verify-scaling` |
| Зловживання | ліміти на хвилину/день/місяць на клієнта, квоти тарифу, загальний бюджет | `verify-ai` |
| Кеш | статичні файли з хешем — `immutable` на рік (Worker); дані — react-query 5 хв; великі модулі (PDF, OCR, Excel, кабінет власника) вантажаться лише коли потрібні | `check-bundle`, `responsive-flow` |

Що свідомо не зроблено: окрема черга (queue) для AI — при 2 одночасних запитах на клієнта й автоповторі
черга не потрібна до десятків тисяч активних клієнтів; Supabase Pro дає ~200–500 одночасних з'єднань
(Supavisor), Edge Functions масштабуються самі. Межу треба підтвердити навантажувальним тестом на тестовому
проєкті Supabase (див. TEST_REPORT, «Що не перевірено»).
