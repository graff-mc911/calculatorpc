# API.md — серверні функції MAISTRO

Уся серверна логіка працює як **Supabase Edge Functions** (Deno) за адресою `https://<project-ref>.supabase.co/functions/v1/<name>`.
Решту даних застосунок читає й пише напряму через Supabase REST/Storage. Доступ до них обмежує RLS: кожен користувач бачить лише свої рядки (див. DATABASE.md і SECURITY.md).

Загальні правила:
- **Авторизація**: заголовок `Authorization: Bearer <JWT користувача>`. Без нього або з недійсним JWT відповідь `401 {"error":"unauthorized"}`. Виняток — `stripe-webhook`: його перевіряє підпис Stripe.
- **CORS**: лише домени з секрету `ALLOWED_ORIGINS` (`_shared/cors.ts`).
- **Помилки**: `{"error": "<код>"}`. Коди стабільні, тексти для людей формує клієнт.
- **Секрети** (OpenAI, Stripe, service role) є тільки в цих функціях і ніколи не повертаються клієнту.

## ai-router — `POST`
Єдина точка входу до AI (див. AI_INTEGRATION.md).

Запит:
```json
{ "mode": "calculator|photo|materials|estimate|price|receipt|document|consult|translate|finance (необов'язково)",
  "text": "до 2000 символів", "images": ["data:image/jpeg;base64,…"], "language": "uk", "units": "metric|imperial" }
```
- `200 {"result": {…}, "usage": {"input_tokens": n, "output_tokens": n}}`. `result` пройшов серверну валідацію за JSON Schema.
- `400`: `bad_json`, `bad_mode`, `text_too_long`, `too_many_images` (більше 4), `empty_request`, а також помилки фото (лише `data:image/*`, до 4 МБ, без зовнішніх URL).
- `402`: немає підписки або закінчився пробний період. `429`: перевищено ліміт за хвилину, день або місячний бюджет.
- `413`: тіло запиту завелике. `502 invalid_ai_output` / `ai_unavailable`, `504 ai_timeout`, `503 ai_not_configured` / `usage_unavailable`.

## recognize-receipt — `POST`
Розпізнає чек за фото. Клієнт спершу запускає OCR на пристрої (tesseract), а результат AI зливає з ним.

Запит: `{"imageBase64": "<base64 або data:URL>", "mimeType": "image/jpeg"}`. Поле `imageUrl` заборонено (`400 image_url_not_allowed`), щоб не було SSRF.

Відповідь `200 {"ok": true, "data": {…}}`: магазин, дата, сума, ПДВ, позиції, попередження. Помилки ті самі, що в `ai-router`, а також `image_required`.

## create-checkout-session — `POST`
Повертає посилання на Stripe Checkout для тарифу MAISTRO PRO (10 €/міс).

Запит: `{}` або `{"plan": "pro"}`. Відповідь: `200 {"url": "https://checkout.stripe.com/…", "mode": "test|live"}`.

Помилки:
- `400 invalid_plan`;
- `409 already_subscribed`;
- `503`: `price_not_configured`, `site_url_not_configured`, а також помилки ключа (`sk_live_` відхиляється без `STRIPE_ALLOW_LIVE=true`);
- `502 stripe_error`.

Пробний період дається лише тим, хто ще його не мав.

## billing-portal — `POST`
Відкриває портал оплати Stripe, де можна змінити картку, переглянути рахунки або скасувати підписку.

Відповідь `200 {"url": "…"}`. Помилки: `404 no_customer`, `503 site_url_not_configured`, `502 stripe_error`.

## stripe-webhook — `POST` (викликає Stripe)
Заголовок `stripe-signature` обов'язковий: без нього `400 missing_signature`, з неправильним `400 bad_signature`.

Обробляються події:
- `checkout.session.completed`;
- `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`;
- `invoice.paid`, `invoice.payment_failed`.

Інші події отримують `200 ignored`.

Кожна подія обробляється рівно один раз: таблиця `stripe_events` і функції `maistro_claim_stripe_event` / `maistro_finish_stripe_event`. На повтор відповідь `200 duplicate`. Якщо обробка впала, відповідь `500`, і Stripe повторить доставку. Порядок подій не важливий: стан береться з об'єкта підписки.

## subscription-status — `GET`/`POST`
Відповідь `200 {"status", "trial_end", "current_period_end", "cancel_at_period_end", "plan"}` або `{"status": "none"}`.

## cancel-subscription — `POST`
Скасовує підписку в кінці оплаченого періоду (`cancel_at_period_end`). Відповідь `200 {"success": true}`.

Помилки: `404` — підписки немає; `400` — скасування вже заплановано. Стара функція; новий інтерфейс веде в `billing-portal`.

## delete-account — `POST`
Повністю видаляє акаунт.

Запит: `{"confirm": "DELETE"}`. Вхід має бути не давнішим за 15 хв, інакше `401 reauth_required`.

Помилки:
- `400 confirm_required` / `bad_request`;
- `409 active_subscription` — спершу треба скасувати підписку;
- `500 cleanup_failed` / `delete_failed`.

Видаляє файли користувача в усіх бакетах (зокрема `project-files`), рядки допоміжних таблиць, а потім сам акаунт. Решта таблиць очищується каскадом `ON DELETE CASCADE`.

Відповідь `200 {"ok": true}`.

## owner-stats — `GET`/`POST`
Агрегати для власника застосунку: кількість користувачів і розподіл за країнами. Доступно лише тому, для кого `is_app_owner()` повертає true, іншим `403`.

## Деплой
```bash
supabase functions deploy ai-router recognize-receipt create-checkout-session billing-portal \
  subscription-status cancel-subscription delete-account owner-stats
supabase functions deploy stripe-webhook --no-verify-jwt
supabase secrets set OPENAI_API_KEY=… AI_MODEL=gpt-5-mini ALLOWED_ORIGINS=… SITE_URL=… \
  STRIPE_SECRET_KEY=sk_test_… STRIPE_WEBHOOK_SECRET=whsec_… STRIPE_PRICE_PRO=price_…
```
`stripe-webhook` деплоїться з `--no-verify-jwt`, бо Stripe не надсилає JWT. Справжність запиту перевіряє підпис.

## Тести
Логіка функцій винесена в `supabase/functions/_shared/**` і перевіряється без Deno:
- `verify-ai` (42) і `verify-receipts` (49) — з фейковим провайдером;
- `verify-billing` (36) — з фейковим Stripe;
- `verify-security` (41) — CORS і секрети.

Реальні виклики OpenAI і Stripe ще не виконувалися, бо ключів немає.
