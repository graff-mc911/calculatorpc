# MAISTRO — Smart Work

Робочий застосунок для майстрів і невеликих будівельних бригад. Він допомагає з розрахунками матеріалів і робіт, веде об'єкти й клієнтів, фото, чеки, фінанси й документи, а AI-помічник підказує на кожному кроці.
Раніше проєкт називався CPC / SCB Light. Production: https://calculatorpc.com (scblight.vercel.app).

Тариф **MAISTRO PRO — 10 €/міс** (Stripe, з пробним періодом). Інтерфейс доступний 8 мовами: українською, англійською, іспанською, німецькою, польською, французькою, італійською й португальською.

## Можливості
- **Калькулятор**: 21 тип робіт. Формули детерміновані, гроші рахуються в цілих центах, AI лише розпізнає завдання.
- **Об'єкти й клієнти**: статуси з історією, дати робіт, календар, фото з розміткою й калібруванням, схеми приміщень.
- **Чеки**: фото → OCR на пристрої + AI → форма, пошук дублікатів.
- **Фінанси**: доходи, витрати, ПДВ, резерв на податки, без подвійного обліку.
- **Документи**: кошторис і акт PDF, Excel/CSV/ZIP об'єкта, фінансовий звіт; кожен документ створюється обраною мовою. Їх можна надіслати через «Поділитися».
- **Архів**: кошик із відновленням, історія дій, ZIP-копія всіх даних.
- **Акаунт**: email, Google, Apple, 2FA, вихід з усіх пристроїв, видалення акаунта.
- **PWA**: застосунок встановлюється на iPhone, Android і Windows.

## Стек
Vite + React 18 + TypeScript + Tailwind на клієнті. Supabase (Postgres з RLS, Auth, Storage, Edge Functions на Deno) на сервері. OpenAI і Stripe викликаються лише з Edge Functions. Хостинг — Vercel.

## Запуск локально
```bash
npm ci
cp .env.example .env.local     # VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY
npm run dev                    # http://localhost:5173
```

## Перевірки
```bash
npm run check                  # TypeScript + ESLint + 22 скрипти перевірок + збірка + бюджет розміру
bash db-test/run.sh            # міграції й RLS на одноразовому Postgres 16
bash db-test/run-drift.sh      # міграції поверх старої production-подібної схеми
npx vite preview --port 4173 &
CHROME_PATH=/usr/bin/google-chrome npm run e2e   # 13 e2e-сценаріїв у браузері
```
Те саме запускає GitHub Actions на кожен push і PR.

## Документація
| Файл | Про що |
|---|---|
| [PROGRESS.md](PROGRESS.md) | стан усіх 20 етапів і відкриті питання до власника |
| [AUDIT.md](AUDIT.md) | аудит вихідного проєкту |
| [ARCHITECTURE.md](ARCHITECTURE.md) | архітектура і структура коду |
| [ROADMAP.md](ROADMAP.md) | етапи й наступні кроки |
| [DATABASE.md](DATABASE.md) | схема, міграції, RLS |
| [SECURITY.md](SECURITY.md) | модель безпеки |
| [AI_INTEGRATION.md](AI_INTEGRATION.md) | AI-ядро, ліміти, зміна моделі |
| [API.md](API.md) | серверні функції |
| [TEST_REPORT.md](TEST_REPORT.md) | результати тестів і що не перевірено |
| [DEPLOYMENT.md](DEPLOYMENT.md) | середовища, випуск, план відкату |
| [CHANGELOG.md](CHANGELOG.md) | зміни |
| [.env.example](.env.example) | змінні середовища й секрети |

## Правила
- API-ключі зберігаються тільки в секретах Supabase. У браузер потрапляють лише `VITE_SUPABASE_URL` і anon key.
- Схему бази змінюють тільки міграції в `supabase/migrations` (лише додавання). Спершу їх застосовують на тестовій базі.
- У `main` (production) зміни потрапляють тільки після погодження власника.
