# SITES_DEPLOY.md — публікація MAISTRO через ChatGPT Sites

Публікувати може лише власник облікового запису ChatGPT: з ChatGPT (веб або desktop) чи з Codex на своєму комп'ютері. З репозиторію чи GitHub Actions опублікувати не можна. Цей файл — покрокова інструкція.

## Що вже підготовлено в коді

| Файл | Призначення |
|---|---|
| `.openai/hosting.json` | Конфігурація Sites. Сховище Sites не використовується (`d1`/`r2` = `null`), бо дані лишаються в Supabase. `project_id` Codex додасть сам. |
| `npm run build:sites` | Збирає `dist/client` (сайт), `dist/server/index.js` (Worker) і `dist/.openai/hosting.json`. |
| `sites/handler.mjs` | Worker. Додає ті самі заголовки безпеки, що були у `vercel.json` (CSP, X-Frame-Options тощо), і правила кешування. Для маршрутів застосунку віддає `index.html`, тож працюють посилання з листів (`/reset-password`, `/login?confirmed=1`). Перенаправляє `www.maistro.pro` на `maistro.pro`. |
| `scripts/verify-sites.mts`, `e2e/sites-flow.mjs` | Тести Worker'а: 25 перевірок і 20 перевірок у браузері в обох можливих режимах роботи платформи. |

## Крок 1. Тестовий сайт (безкоштовно до 31.01.2027)

1. На своєму комп'ютері: `git clone https://github.com/graff-mc911/calculatorpc && cd calculatorpc && git checkout feature/maistro-sites`.
2. Відкрийте цю папку в Codex (desktop app або CLI) і напишіть:

   > Deploy this project with Sites as a **new test site** named "maistro-test". Build command: `npm ci && npm run build:sites`. Output: `dist/client` for static files and `dist/server/index.js` as the Worker entry. Keep `.openai/hosting.json` without D1/R2. Before deploying, tell me (1) whether the Worker receives static files through an `ASSETS` binding or the platform serves `dist/client` first, and (2) whether response headers set by the Worker reach the browser. Do not change `sites/handler.mjs` logic without showing me the diff.

3. У налаштуваннях сайту (More actions → Settings) додайте змінні середовища, потрібні під час збірки. Обидві публічні:
   - `VITE_SUPABASE_URL` = `https://<ref>.supabase.co`. Для тестів краще вказати окремий тестовий проєкт Supabase.
   - `VITE_SUPABASE_ANON_KEY` = anon key цього проєкту.

   Ключі OpenAI і Stripe сюди **не** додавайте. Вони потрібні лише в секретах Supabase.
4. Save a version → Deploy. Codex покаже адресу сайту.

## Крок 2. Перевірка тестового сайту

Відкрийте в браузері DevTools → Network:
- [ ] `https://<адреса>/reset-password` відкривається як застосунок, а не як помилка 404.
- [ ] У відповіді на документ є заголовки `content-security-policy` і `x-frame-options: DENY`.
- [ ] `https://<адреса>/manifest.json` повертає JSON.
- [ ] Повний чек-лист на iPhone, Android і Windows (DEPLOYMENT.md, крок 2).

Якщо заголовків немає або прямі посилання не працюють, напишіть мені, що показав Codex у пунктах (1) і (2). Я адаптую збірку.

## Крок 3. Supabase для нової адреси

Supabase → Authentication → URL Configuration:
- **Site URL**: адреса сайту (пізніше `https://maistro.pro`).
- **Redirect URLs**: `https://<адреса>/**`.

У секретах Edge Functions: `ALLOWED_ORIGINS` (додати адресу) і `SITE_URL`.

## Крок 4. Домен maistro.pro (лише після вашого погодження)

1. Купити домен у реєстратора (Sites доменів не продає) або підтвердити, що він уже ваш.
2. Settings сайту → **Add domain** → `maistro.pro`. Скопіювати DNS-записи, які покаже Sites, і додати їх у реєстратора. Повторити для `www.maistro.pro`: Worker сам перенаправляє www на основний домен.
3. Після перевірки домену HTTPS-сертифікат видається автоматично. Це треба перевірити в статусі домену.
4. Оновити Supabase (крок 3) і Stripe (success/cancel URL через `SITE_URL`) на `https://maistro.pro`.

Власний домен коштує 25 кредитів на місяць із ліміту Plus після 01.02.2027 (COSTS.md).

## Оновлення сайту надалі

Зміни потрапляють у GitHub, як і раніше. Щоб опублікувати їх: `git pull` у папці → Codex: «Save a new version from the current commit and deploy it» → перевірити адресу.

Окремої тестової адреси в Sites немає: кожен deploy одразу стає production. Тому спершу оновлюйте тестовий сайт, а потім основний.
