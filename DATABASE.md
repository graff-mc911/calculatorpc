# MAISTRO — база даних

Supabase Postgres (проєкт `dnqudrucyypmfuskyfjw`). Уся схема описана міграціями в
`supabase/migrations/` (46 файлів). Після етапу 14 **порожня база, на яку застосовано всі
міграції, має повну схему**, яку використовує застосунок — включно з таблицями, що раніше були
створені вручну тільки в production (`company_profile`, `expense_documents`, `expense_document_items`).

## Правила (перевіряються тестом `db-test/tests/060_schema_conventions.sql`)

| Правило | Як дотримано |
|---|---|
| Ідентифікатори — UUID | `id uuid DEFAULT gen_random_uuid()` у всіх таблицях. Винятки: `activity_log.id` — внутрішній `bigint identity`; `stripe_events.id` — ідентифікатор події Stripe (`evt_…`). |
| Власник рядка | `user_id` (старі таблиці) або `owner_id` (нові таблиці етапів 5–9) → `auth.users(id) ON DELETE CASCADE`. Дочірні рядки (`invoice_items`, `expense_document_items`) належать власнику батьківського документа. |
| RLS | Увімкнено на **кожній** таблиці `public`. Політики пускають тільки власника (`auth.uid()`); у нових таблицях при вставці ще й перевіряється, що пов'язані об'єкт/клієнт/рахунок належать цьому користувачу (захист від IDOR). Знахідка для етапу 15: `invoices` перевіряє лише `user_id`, а не власника `client_id`/`project_id`. |
| `created_at` / `updated_at` | На всіх таблицях з даними користувача. `updated_at` оновлює тригер `maistro_touch_updated_at` (або старий `update_updated_at_column`). Без `updated_at` за задумом: журнали (`activity_log`, `ai_usage`, `project_status_history`), чат/звернення, довідники. |
| `deleted_at` (кошик) | Рівно на: `projects`, `clients`, `calendar_events`, `project_files`, `expense_documents`. Решта — дочірні записи (видаляються разом з батьком) або фінансові документи, для яких діє окремий статус. Список зафіксовано тестом, щоб зміна була свідомою. |
| Гроші | `numeric(14,2)` у нових таблицях; у застосунку — цілі центи (`src/core/money.ts`). |
| Функції SECURITY DEFINER | Завжди з `SET search_path` (перевіряє тест). |

## Таблиці

### Дані користувача
| Таблиця | Призначення | Власник | Кошик |
|---|---|---|---|
| `company_profile` | Реквізити фірми, логотип, підпис (1 рядок на користувача — унікальний індекс) | `user_id` | — |
| `clients` | Клієнти | `user_id` | ✓ |
| `projects` | Об'єкти: статус (8 станів + legacy `draft`), дати, бюджет | `user_id` | ✓ |
| `project_status_history` | Історія статусів (пише лише тригер) | `owner_id` | журнал |
| `project_work_items` | Роботи кошторису | `user_id` | з об'єктом |
| `project_expenses` | Витрати об'єкта | `user_id` | з об'єктом |
| `project_prepayments` | Аванси | `user_id` | з об'єктом |
| `project_files` | Фото/документи у приватному bucket `project-files` | `owner_id` | ✓ |
| `calendar_events` | Календар | `owner_id` | ✓ |
| `invoices`, `invoice_items` | Рахунки, акти, завантажені інвойси | `user_id` | статус |
| `invoice_payments` | Оплати рахунків | `user_id` | — |
| `receipts` | Квитанції (старий модуль) | `user_id` | — |
| `expense_documents`, `expense_document_items` | Чеки/документи витрат (сканування, AI), `file_sha256` для дублікатів | `user_id` | ✓ |
| `activity_log` | Історія дій (пише лише тригер, клієнт лише читає) | `owner_id` | журнал |
| `ai_usage` | Облік AI-запитів і вартості (пише лише сервер) | `owner_id` | журнал |
| `subscriptions` | Підписка (Stripe, пише лише webhook; клієнт тільки читає) | `user_id` | — |
| `stripe_events` | Журнал подій Stripe для ідемпотентності (лише сервер, без політик для клієнта) | — | журнал |
| `user_app_meta` | Країна користувача | `user_id` | — |
| `app_config` | Налаштування власника: бюджет, пороги сповіщень, фіксовані витрати, комісії, ліміти планів (читає/змінює лише власник, сервер — `service_role`) | — | — |
| `usage_packs` | Додаткові пакети (AI-запити, скани, ГБ) з терміном дії; пише лише сервер, клієнт читає свої | `user_id` | — |
| `ai_inflight` | Слоти AI-запитів, що виконуються зараз (захист від перевантаження; пише лише сервер, протухають за 90 с) | `owner_id` | — |
| `budget_alerts` | Сповіщення про перевищення порогів бюджету (пише сервер, власник лише позначає прочитаним) | — | журнал |
| `contact_threads`, `contact_messages` | Звернення в підтримку | `user_id` | — |

### Спільні / довідники (читання для всіх, запис — лише власник застосунку через `is_app_owner()` або сервер)
`works`, `work_prices`, `work_materials`, `materials`, `material_prices`, `material_suppliers`,
`suppliers`, `price_countries`, `site_announcements`, `chat_rooms`, `chat_messages`, `app_owners`.

### Файлове сховище (Storage)
| Bucket | Доступ зараз | Використання |
|---|---|---|
| `project-files` | приватний, підписані URL | фото й документи об'єктів (етап 7) |
| `invoice-pdfs` | приватний | PDF рахунків |
| `company-logos` | публічний | логотип/підпис у PDF |
| `scanned-documents` | **публічний** | скани чеків — план: зробити приватним (етап 15, потрібна згода власника) |
| `uploaded-invoices` | **публічний** | завантажені інвойси — те саме |

## Міграції етапу 14

`20261208150000_baseline_drift_tables_and_conventions.sql`:
- `CREATE TABLE IF NOT EXISTS` для трьох таблиць, яких не було в репозиторії; кожна колонка —
  `ADD COLUMN IF NOT EXISTS` (nullable або з default), тож на production нічого не перезаписується.
- RLS + політики `maistro_*_owner`; унікальний індекс `company_profile(user_id)` створюється тільки якщо немає дублікатів.
- `updated_at` + тригер для `invoice_payments`, `project_prepayments`, `company_profile`, `expense_documents`.
- `expense_documents`: `project_id` (→ `projects`, `ON DELETE SET NULL`), `deleted_at`, тригер історії.
- План відкату — у коментарі на початку файлу. Даних міграція не видаляє.

## Як перевіряються міграції (окрема тимчасова база, не production)

```bash
bash db-test/run.sh        # чиста база: shim Supabase + усі міграції + тести db-test/tests/*.sql
bash db-test/run-drift.sh  # «як production»: спершу створює старі ручні таблиці з даними,
                           # потім усі міграції, перевірка що дані цілі, повторне застосування (ідемпотентність)
```
Обидва запускаються в CI. Тести працюють від імені двох користувачів (роль `authenticated`
з різними `auth.uid()`) і перевіряють, що чужі рядки не видно і не змінити.

## Застосування до production (тільки після погодження власника)

1. Зробити резервну копію (Supabase → Database → Backups) або `pg_dump`.
2. Надіслати дамп схеми production (`supabase db dump --schema public`) — звірити реальні типи
   колонок трьох «ручних» таблиць із міграцією (тип `user_id` має бути `uuid`).
3. Застосувати нові міграції (`20261208100000`…`20261208150000`) спершу на тестовому проєкті Supabase,
   прогнати застосунок, потім — на production (`supabase db push`).
4. Відкат — SQL у шапці кожної міграції; дані при відкаті не видаляються.
