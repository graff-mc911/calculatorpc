# DEPLOYMENT.md — MAISTRO v2

Головне правило: **діючий сайт не змінюється, доки власник не підтвердить, що нова версія працює.**
Production оновлюється лише злиттям у `main`. Злиття робить або погоджує власник.

## Середовища

| Середовище | Звідки | Адреса | Дані |
|---|---|---|---|
| Production | гілка `main` (зараз `0f929dd`) | scblight.vercel.app / calculatorpc.com | production Supabase `dnqudrucyypmfuskyfjw` |
| Preview | кожен push у гілку / PR (Vercel створює автоматично) | `calculatorpc-git-<гілка>-….vercel.app` | **тестовий** Supabase-проєкт (див. нижче) |
| CI | GitHub Actions `.github/workflows/build.yml` на кожен push і PR | — | одноразовий Postgres 16 + mock Supabase, без реального бекенду |
| Локально | `npm run dev` | localhost:5173 | `.env.local` |
| Резервна копія коду | `backup/pre-maistro-2026-12-08` | — | = `main` до початку робіт |

### CI (GitHub Actions)
На кожен push у `main`, `feature/**` і на PR: TypeScript → ESLint → 22 скрипти перевірок → міграції й RLS на чистому Postgres + симуляція старої бази → production-збірка → бюджет розміру (300 КБ) → 13 e2e-сценаріїв у Chromium. Злиття в `main` з червоним CI не робити.

### Vercel Preview — **зараз заблоковано**
Усі коміти гілки `feature/maistro-v2` отримують статус Vercel `failure — Account is blocked.` (а останній деплой `main` 10.10.2026 був успішним).
Це налаштування акаунта Vercel, з коду не виправляється. Що перевірити власнику:
1. Vercel → Dashboard: чи немає банера про паузу акаунта / ліміти / оплату, і лист від Vercel на пошті власника.
2. Якщо Vercel блокує коміти від автора, який не є членом команди (коміти гілки підписані автором `Claude`): у проєкті відкрити невдалий деплой і натиснути **Redeploy**, або деплоїти Preview з власного комп'ютера: `npx vercel` (без `--prod`) у гілці `feature/maistro-v2`.
3. У Vercel → Settings → Environment Variables для **Preview** задати `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` тестового Supabase-проєкту, щоб Preview не писав у production-базу.

## Змінні та секрети

Повний перелік — `.env.example`.
- Vercel (публічні, потрапляють у браузер): `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`.
- Supabase Edge Functions (`supabase secrets set …`, **ніколи** не у Vercel і не з префіксом `VITE_`): `OPENAI_API_KEY`, `AI_MODEL`, `ALLOWED_ORIGINS`, `SITE_URL`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_PRO` (+ старі `STRIPE_PRICE_MONTHLY/YEARLY`, поки є старі підписники). `STRIPE_ALLOW_LIVE=true` — лише після погодження комерційного запуску.

## Порядок випуску

### Крок 1. Тестовий Supabase-проєкт (потрібен власник)
1. Створити окремий проєкт Supabase (безкоштовний план).
2. `supabase link --project-ref <test-ref>` → `supabase db push` — застосує всі міграції.
3. Задеплоїти функції: `supabase functions deploy ai-router recognize-receipt delete-account billing-portal create-checkout-session subscription-status cancel-subscription owner-stats` і окремо `supabase functions deploy stripe-webhook --no-verify-jwt`. Вебхук у Stripe: `https://<ref>.supabase.co/functions/v1/stripe-webhook`, події перелічені в API.md.
4. Секрети з розділу вище (Stripe — **тестові** ключі `sk_test_`).
5. Auth: підтвердження email, Redirect URLs (Preview-домен), за бажання Google/Apple, MFA TOTP.
6. Запустити на тестовій базі `db-test/tests/070_two_user_isolation.sql` логіку вручну або перевірити двома тестовими акаунтами, що чужі дані не видно.

### Крок 2. Перевірка Preview на реальних пристроях
На Preview-адресі пройти чек-лист на **iPhone (Safari)**, **Android (Chrome)**, **Windows (Edge або Chrome)**:
- [ ] Реєстрація, лист підтвердження, вхід, вихід, скидання пароля.
- [ ] Калькулятор: розрахунок і збереження в об'єкт.
- [ ] Об'єкт: створити, додати фото з камери, подію в календарі.
- [ ] Чек: сфотографувати, розпізнати, зберегти; відкрити збережене фото.
- [ ] Фінанси: дохід/витрата, звіт PDF і Excel відкриваються.
- [ ] Документи: кошторис PDF і акт, «Поділитися».
- [ ] Мова: змінити на іншу, документ створюється цією мовою.
- [ ] Тариф: Checkout з тестовою карткою `4242 4242 4242 4242`, після оплати доступ PRO, портал оплати відкривається.
- [ ] Архів: видалити й відновити з кошика, завантажити ZIP-копію.
- [ ] «Додати на головний екран» (iPhone, Android) і «Встановити» (Windows): правильна іконка MAISTRO, відкривається без адресного рядка.

### Крок 3. Pull request у `main`
PR `feature/maistro-v2 → main` відкрито для перегляду. Він **не** зливається без погодження власника.

### Крок 4. Production (тільки після погодження власника)
1. **Резервна копія production-бази**: Supabase → Database → Backups (або `pg_dump`) безпосередньо перед кроком 2.
2. `supabase link --project-ref dnqudrucyypmfuskyfjw` → `supabase db push --dry-run` (переглянути список) → `supabase db push --include-all`. Нові міграції `20261208100000…170000` — лише додають таблиці, колонки, індекси й політики; нічого не видаляють і не переписують дані (перевірено `db-test/run-drift.sh`).
3. Задеплоїти функції й задати секрети (як у кроці 1, але `ALLOWED_ORIGINS`/`SITE_URL` — production-домени).
4. Злити PR у `main` → Vercel автоматично зробить production-деплой.
5. Пройти скорочений чек-лист кроку 2 на production.
6. Окремо, за окремим погодженням: `supabase/manual/2026-12-make-file-buckets-private.sql` (робить сховища чеків/рахунків приватними — код уже працює з підписаними посиланнями в обох режимах).

## Private buckets (міграція `20261209140000`, перед застосуванням до production)

Після міграції чеки (`scanned-documents`), завантажені рахунки (`uploaded-invoices`) і PDF (`invoice-pdfs`)
відкриваються лише через підписані посилання. Файл, що лежить не в папці свого власника, стане недоступним.
Перевірка в SQL Editor production (лише читання):

```sql
SELECT bucket_id, count(*) AS files_outside_owner_folder
FROM storage.objects
WHERE bucket_id IN ('scanned-documents', 'uploaded-invoices', 'invoice-pdfs')
  AND (storage.foldername(name))[1] IS DISTINCT FROM coalesce(owner_id, owner::text)
GROUP BY bucket_id;
```

Порожній результат — можна застосовувати. Якщо є рядки — спершу вирішити з власником, що робити з цими файлами (нічого не видаляти).
Відкат: `UPDATE storage.buckets SET public = true WHERE id IN ('scanned-documents', 'uploaded-invoices');`

## План відкату

| Що зламалося | Як відкотити | Час |
|---|---|---|
| Сайт (фронтенд) | Vercel → Deployments → попередній production-деплой (`0f929dd`) → **Instant Rollback / Promote to Production**. Код у git не змінюється. | ~1 хв |
| Потрібно повернути код у `main` | `git revert -m 1 <merge-коміт>` і push (без force push, історія не переписується). Гілка `backup/pre-maistro-2026-12-08` залишається незмінною копією. | ~5 хв |
| Edge Function | `git checkout backup/pre-maistro-2026-12-08 -- supabase/functions/<name>` → `supabase functions deploy <name>`. | ~2 хв |
| Міграції бази | Міграції адитивні: стара версія сайту працює з новою схемою (нові колонки мають значення за замовчуванням, старі не видалені). Тому при відкаті фронтенду базу **не відкочувати**. Повне повернення — лише з резервної копії кроку 4.1 і лише за рішенням власника (буде втрачено дані після копії). | — |
| Приватні сховища | Скрипт містить блок зворотної дії (зробити бакети знову публічними). | ~1 хв |
| Оплати | `STRIPE_ALLOW_LIVE` не встановлено → живі платежі неможливі; вебхук ідемпотентний, повторна доставка подій безпечна. | — |

### Примітка: дубльована версія міграції
На `main` дві міграції мали однакову версію `20261007010000`. Через це Supabase Preview падав з помилкою `duplicate key … schema_migrations_pkey`, а `supabase db push` на чистій базі не проходить. Файл `company_profile_signature_and_paths` перейменовано на `20261007010001_…`. Обидві міграції ідемпотентні: перевіряють `IF NOT EXISTS`, тож повторне виконання нічого не змінює.
На production, де записана лише версія `20261007010000`, CLI побачить «стару» незастосовану міграцію `20261007010001` і попросить `supabase db push --include-all`. Це безпечно: якщо колонки вже існують, міграція нічого не робить. `db-test/run.sh` тепер падає, якщо версії міграцій повторюються.

### Примітка про стару міграцію
У `20260928150000_community_chat.sql` виправлено три UUID кімнат чату (`…0000es`, `…0000ua`, `…0000in` — невалідні hex, через них міграція падала на чистій базі). На production ця міграція вже застосована і повторно не запускається; вставка має `ON CONFLICT (slug) DO UPDATE`, тож дані не дублюються.

## PWA
Маніфест, іконки 192/512 (any + maskable), apple-touch-icon 180, iOS meta-теги, ярлики — перевіряє `scripts/verify-pwa.mts` (37 перевірок).
Service worker навмисно **не кешує**: `sw.js`/`service-worker.js` порожні (без обробника `fetch`), а застосунок видаляє старі воркери — раніше кешування ламало іконку на iPhone. Наслідок: повноцінного офлайн-режиму немає, сайт потребує інтернету; встановлення на головний екран працює.
