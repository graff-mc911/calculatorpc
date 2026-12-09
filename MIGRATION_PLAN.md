# MIGRATION_PLAN.md — MAISTRO: Vercel → ChatGPT Sites, домен maistro.pro

Етап 1 нового ТЗ (2026-12-09). Гілка `feature/maistro-sites`, створена від `feature/maistro-v2` (`87a2fa8`), бо вся робота етапів 1–20 (PR #29) ще не злита в `main`.

## 1. Що таке ChatGPT Sites зараз (перевірено 2026-12-09)

| Питання | Відповідь | Джерело |
|---|---|---|
| Статус | Публічна бета з липня 2026; доступно на Plus, Pro, Business, Enterprise (не на Free/Go) | [shawnlehner.com](https://www.shawnlehner.com/blog/how-chatgpt-sites-works/) |
| Як деплоїти | Лише з ChatGPT (веб або desktop) чи Codex: «Deploy this project with Sites» з папки проєкту. Два кроки: **Save a version** (прив'язана до Git-коміту) → **Deploy**. Публічного CLI/API для деплою з GitHub Actions не описано | [learn.chatgpt.com — Manage a site](https://learn.chatgpt.com/docs/sites/managing-a-site), [flaviocopes.com](https://flaviocopes.com/chatgpt-sites/) |
| GitHub | Прямої інтеграції з GitHub не описано. Sites зберігає власний Git-репозиторій сайту; наш GitHub лишається джерелом коду, деплой — вручну з Codex | [flaviocopes.com](https://flaviocopes.com/chatgpt-sites/) |
| Середовище | **Static-only** (папка `dist`, без сервера) або **server-backed** — модуль, сумісний з Cloudflare Workers (`dist/server/index.js` з `fetch(request, env, ctx)`), сховища D1 (SQLite, до 10 ГБ) і R2. HTTP/HTTPS/WebSocket — так; прямий TCP (наприклад, драйвер Postgres) — ні | [learn.chatgpt.com — Sites](https://learn.chatgpt.com/docs/sites), [shawnlehner.com](https://www.shawnlehner.com/blog/how-chatgpt-sites-works/) |
| Конфігурація | `.openai/hosting.json`: `project_id`, `static.directory`, `d1`, `r2`. Секрети — лише в налаштуваннях сайту в ChatGPT | там само |
| Власний домен | Так (не в Enterprise). Домен купується окремо; Sites дає DNS-записи для підключення | [Manage a site](https://learn.chatgpt.com/docs/sites/managing-a-site) |
| Оплати | Тільки через стороннього процесора (Stripe — підходить) | [learn.chatgpt.com — Sites](https://learn.chatgpt.com/docs/sites) |
| Ціна | Безкоштовно до 31.01.2027; з 01.02.2027 — понад місячний ліміт Plus (125 кредитів) | [Usage and cost](https://learn.chatgpt.com/codex/sites/usage-and-cost) |

### Не задокументовано (треба перевірити в Codex перед переходом)
1. **Заголовки відповіді** (CSP, X-Frame-Options тощо): для static-only способу не описано.
2. **SPA-fallback** — чи віддає static-only `index.html` для глибоких посилань (`/reset-password`, `/login?confirmed=1`, `/projects/…`). Для нас це **обов'язково**: посилання з листів Supabase ведуть саме на такі адреси.
3. Чи працює service worker і `manifest.json` з правильним `Content-Type`.
4. Що відбувається із сайтом, якщо підписка ChatGPT власника закінчиться.
5. Ціна одного кредиту в євро (показується лише під час покупки).

## 2. Залежності від Vercel у коді (аудит)

| Що | Де | Що робимо |
|---|---|---|
| Заголовки безпеки (CSP, X-Frame-Options, Referrer-Policy, Permissions-Policy, COOP) | `vercel.json` (генерує `scripts/csp.mjs`) | Перенести у Worker-обгортку (варіант Б) або в `<meta http-equiv>` (варіант А, без `frame-ancestors`) |
| SPA-rewrite усіх маршрутів на `index.html` | `vercel.json` → `rewrites` | Worker-обгортка або fallback Sites |
| Cache-Control для `/assets`, іконок, `sw.js`, `manifest.json` | `vercel.json` → `headers` | Worker-обгортка |
| Тест, що `vercel.json` актуальний | `scripts/verify-security.mts`, `scripts/verify-pwa.mts` | Переписати на нову конфігурацію |
| Git-інтеграція Vercel (автодеплой, статус «Account is blocked») | налаштування акаунта власника | Відключає власник **після** запуску на Sites (етап 10) |
| Адреси `scblight.vercel.app`, `calculatorpc.com` | `.env.example`, `cors.ts`, `index.html` (canonical/og), `sitemap.xml`, `robots.txt`, `DocumentMeta.tsx`, email підтримки | Замінити на `maistro.pro` (етап 3) |

**Чого немає**: Vercel Functions, Vercel Analytics, `@vercel/*` пакетів, Edge Middleware. Уся серверна логіка (AI, Stripe, видалення акаунта) — у **Supabase Edge Functions**, тож вона на Vercel не залежить і переносити її на Cloudflare Workers не потрібно.

## 3. Рекомендована архітектура

```
maistro.pro ──► ChatGPT Sites (статичний SPA + мінімальний Worker: заголовки й SPA-fallback)
                    │  браузер ходить напряму (HTTPS)
                    ▼
            Supabase: Auth · Postgres (RLS) · Storage (приватні бакети) · Edge Functions
                    │                         (ai-router, recognize-receipt, Stripe, delete-account)
                    ▼
               OpenAI API · Stripe
```

- **Не використовуємо D1/R2 Sites.** Дані лишаються в Supabase: там уже є RLS, бекапи, міграції. Перенесення бази в D1 (SQLite) означало б переписати схему, RLS і всі запити й втратити ізоляцію на рівні бази.
- **Секрети не дублюємо в Sites.** Ключі OpenAI і Stripe лишаються в секретах Supabase, бо їх використовують тільки Edge Functions. У Sites потрібні лише публічні `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` — вони вбудовуються під час збірки.
- **Сайт без сховища Sites** → немає базової плати 25 кредитів/міс. за «site with storage».

### Варіант А — static-only (простіше)
`.openai/hosting.json` → `{"static": {"directory": "dist"}}`. Працює, **тільки якщо** Sites віддає `index.html` для невідомих шляхів. CSP — через `<meta http-equiv>`. Втрачаємо `frame-ancestors` / X-Frame-Options (захист від clickjacking) і керування кешем.

### Варіант Б — static + мінімальний Worker (рекомендую)
Worker (`dist/server/index.js`, ~50 рядків, без залежностей) віддає файли з `dist`, ставить ті самі заголовки, що й зараз у `vercel.json`, і повертає `index.html` для маршрутів застосунку. Так зберігаються захист і поведінка, перевірені тестами. Як Sites віддає статичні файли Worker'у (binding на кшталт `ASSETS`), не задокументовано — це перше, що Codex має підтвердити на тестовому сайті.

## 4. Резервні копії

| Що | Стан |
|---|---|
| Код до MAISTRO | гілка `backup/pre-maistro-2026-12-08` (= `main` `0f929dd`) |
| Код MAISTRO v2 | `feature/maistro-v2` (PR #29), не змінюється цією роботою |
| **База production** | **Потрібен власник**: Supabase → Database → Backups (або `pg_dump`). З цього середовища production-база недоступна, а дамп містить персональні дані |
| Файли Storage | Не переносяться: лишаються в Supabase |

## 5. План міграції без втрати даних

Дані не переносяться взагалі: Supabase лишається тією самою базою. Міграція стосується лише того, звідки віддається фронтенд.

1. **(код)** Підготувати збірку для Sites: `.openai/hosting.json`, Worker-обгортка, перенесення заголовків, тести (етап 2).
2. **(власник + Codex)** Створити тестовий сайт у ChatGPT Sites з цієї гілки — Codex на комп'ютері власника. Перевірити пункти розділу 1 «Не задокументовано».
3. **(власник)** Supabase → Auth → Redirect URLs: додати адресу тестового сайту; `ALLOWED_ORIGINS` у секретах функцій — теж.
4. Перевірити тестовий сайт на iPhone/Android/Windows (чек-лист DEPLOYMENT.md).
5. **(власник, платно — після погодження)** Домен `maistro.pro`: купити або підтвердити, що вже є; додати DNS-записи з налаштувань Sites; `www` → `maistro.pro`.
6. Supabase Auth Site URL / Redirect URLs, `SITE_URL`, `ALLOWED_ORIGINS`, Stripe webhook/redirects → `maistro.pro`.
7. Старий сайт працює паралельно, поки власник не підтвердить новий. Потім — відключення Vercel (етап 10, за погодженням).

## 6. Обмеження, про які варто знати власнику

- **Немає автодеплою з GitHub.** Кожне оновлення — «Save a version» + «Deploy» у ChatGPT/Codex. GitHub Actions лишається для тестів, але не публікує сайт.
- **Немає staging-адреси:** кожен deploy — це production. Для тестів потрібен **окремий** сайт у Sites.
- **Бета-сервіс**, умови й ціни змінюються (ціни щойно оголошені на лютий 2027).
- Сайт прив'язаний до облікового запису ChatGPT власника.
- Політику конфіденційності MAISTRO доведеться доповнити: хостинг фронтенду — OpenAI/Cloudflare.
