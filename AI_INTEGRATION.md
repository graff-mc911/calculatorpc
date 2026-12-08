# AI_INTEGRATION.md — інтелектуальне ядро MAISTRO

## Потік
```
Браузер (askAi) ──JWT──► Edge Function ai-router
   1. JWT → user; підписка → план (pro / trial / none)
   2. ai_usage_counters(): запитів за хвилину / день, вартість за місяць → ліміти
   3. Валідація запиту: режим, текст ≤ 2000, ≤ 4 фото, тільки data:image/* ≤ 4 МБ (без зовнішніх URL → немає SSRF)
   4. redactPII(): email, телефон, IBAN, номер картки → [email]/[phone]/...
   5. AiProvider.complete(): structured output (strict JSON Schema), таймаут 45 с
   6. validateAiResult(): серверна перевірка, обрізання рядків, відкидання невідомих значень,
      «user»-значення, яких немає в тексті користувача, → «ai_estimate»
   7. ai_usage: режим, модель, токени, вартість (мікродолари), статус, затримка. БЕЗ тексту/фото/відповіді
```

## Файли
| Файл | Що |
|---|---|
| `supabase/functions/ai-router/index.ts` | HTTP-обгортка (Deno): auth, підписка, лічильники, запис usage |
| `supabase/functions/_shared/ai/router.ts` | логіка без Deno API (тестується в `npm test`) |
| `_shared/ai/schema.ts` | 10 режимів, 21 тип робіт, JSON Schema, валідація |
| `_shared/ai/provider.ts`, `openai.ts` | інтерфейс провайдера + реалізація OpenAI |
| `_shared/ai/limits.ts` | ліміти за планом, перевірка фото |
| `_shared/ai/pricing.ts` | ціни моделей → вартість запиту |
| `_shared/ai/privacy.ts` | мінімізація персональних даних |
| `_shared/ai/prompt.ts` | системні правила (не вигадувати розміри, позначати ризики) |
| `src/features/ai/aiClient.ts` | клієнт: `askAi()`, зменшення фото, тексти помилок |
| `supabase/migrations/20261208100000_ai_usage.sql` | таблиця `ai_usage` + RLS + `ai_usage_counters()` |

## Розпізнавання чеків (`recognize-receipt`)
Той самий провайдер, ліміти та облік `ai_usage`, але окремий обробник `_shared/receipt/handler.ts`: приймає лише base64-фото (без URL), повертає нормалізований чек із попередженнями.
На клієнті паралельно працює OCR tesseract.js (файли самохостяться в `/vendor/tesseract`); результат AI зливається з OCR не довше 8 с — якщо OCR не встиг, використовується відповідь AI. Тести: `verify-receipts` (49), `verify-receipt-normalize` (25), e2e `receipt-flow`.

## Режими
`calculator`, `photo`, `materials`, `estimate`, `price`, `receipt`, `document`, `consult`, `translate`, `finance`.
Якщо режим не передано, модель визначає його сама (поле `mode` у відповіді).

## Принцип «AI не рахує»
AI повертає тип роботи, розміри з позначкою джерела (`user` / `ai_estimate`) і список відсутніх розмірів (`missing`) із питаннями.
Кількості матеріалів, запас, вартість і прибуток рахує детермінований код (`src/core/calc`, етап 6). Прості арифметичні та фінансові операції AI не викликають.

## Зміна моделі
- Модель: секрет `AI_MODEL` (типово `gpt-5-mini`). Додайте ціну в `pricing.ts` (невідома модель рахується за найвищою ставкою).
- Інший постачальник: нова реалізація `AiProvider`, вибір у `ai-router/index.ts`. Клієнт не змінюється.

## Ліміти (план → хвилина / день / бюджет на місяць)
| План | /хв | /день | бюджет |
|---|---|---|---|
| pro (10 €/міс) | 6 | 150 | $2.00 |
| trial | 4 | 30 | $0.30 |
| без підписки | 0 | 0 | 0 |

## Кешування
Відповіді AI не кешуються: запити містять приватні фото й описи конкретних об'єктів, і спільний кеш ризикує витоком між користувачами. Безпечне кешування: зменшення фото на клієнті, react-query кеш на клієнті, детерміновані розрахунки без AI.

## Налаштування (власник)
```
supabase secrets set OPENAI_API_KEY=... AI_MODEL=gpt-5-mini ALLOWED_ORIGINS=https://<домен>
supabase db push            # спочатку на тестовій базі!
supabase functions deploy ai-router
```

## Тести
- `scripts/verify-ai.mts` — 42 перевірки: валідація схеми, анти-галюцинації, ліміти, ціни, PII, роутер з фейковим провайдером (400/402/429/502/504, запис usage), OpenAI-провайдер з фейковим fetch (strict schema, таймаут, без ехо тіла помилки).
- `db-test/tests/010_ai_usage.sql` — RLS: користувач бачить лише своє, клієнт не може писати, лічильники тільки для service_role.
- Реальний виклик OpenAI не виконувався (немає ключа).
