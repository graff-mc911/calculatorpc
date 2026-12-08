// Objects: 8 statuses, history, dates, calendar events (mocked Supabase, stateful).
// Usage: node e2e/objects-flow.mjs <baseUrl>
import { chromium } from 'playwright';
import { installSupabaseMock } from './mockSupabase.mjs';

const base = process.argv[2] || 'http://localhost:4173';
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
let failed = 0;
let passed = 0;
const check = (c, m) => (c ? (passed++, console.log(`OK: ${m}`)) : (failed++, console.error(`FAIL: ${m}`)));

const now = new Date();
const y = now.getFullYear();
const mo = String(now.getMonth() + 1).padStart(2, '0');
const USER_ID = '11111111-1111-4111-8111-111111111111';
const row = (id, name, status, extra = {}) => ({
  id, user_id: USER_ID, name, status, address: null, client_id: null, client_name: null, currency: 'EUR',
  expense_budget: 0, notes: null, start_date: null, end_date: null, deleted_at: null,
  created_at: `${y}-01-02`, updated_at: `${y}-01-02`, ...extra,
});
const tables = {
  projects: [
    row('p1', 'Квартира, вул. Шевченка, 12', 'in_progress', { start_date: `${y}-${mo}-05`, end_date: `${y}-${mo}-20` }),
    row('p2', 'Ванна кімната, вул. Франка, 8', 'draft'),
    row('p3', 'Старий об’єкт', 'archived'),
  ],
  calendar_events: [],
  project_status_history: [],
};

async function open(opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('dialog', (d) => d.accept());
  const calls = [];
  await installSupabaseMock(page, { calls, stateful: true, tables, ...opts });
  return { ctx, page, errors, calls };
}
const count = (calls, s) => calls.filter((c) => c === s).length;

// 1. Objects list: filters by status groups, legacy draft shown as "Нове"
{
  const { ctx, page, errors } = await open();
  await page.goto(`${base}/projects`, { waitUntil: 'networkidle' });
  check(await page.getByText('Квартира, вул. Шевченка, 12').isVisible(), 'active object listed');
  check(!(await page.getByText('Старий об’єкт').isVisible()), '"Усі" hides archived object');
  check(await page.getByText('Нове', { exact: true }).first().isVisible(), 'legacy draft shown as "Нове"');
  await page.getByRole('button', { name: /Архів/ }).click();
  check(await page.getByText('Старий об’єкт').isVisible(), 'archive chip shows archived object');
  check(!(await page.getByText('Квартира, вул. Шевченка, 12').isVisible()), 'archive chip hides active objects');
  await page.getByRole('button', { name: 'Календар' }).click();
  await page.waitForURL('**/calendar');
  check(true, 'Objects → Календар button opens calendar');
  check(errors.length === 0, `no page errors on objects list (${errors.join('; ')})`);
  await ctx.close();
}

// 2. Object card: status change + history + dates + calendar events
{
  const { ctx, page, errors, calls } = await open();
  await page.goto(`${base}/projects/p1`, { waitUntil: 'networkidle' });
  const card = page.getByLabel('Статус і терміни');
  await card.waitFor();
  check(await card.getByText('В роботі').first().isVisible(), 'current status shown');
  await card.getByRole('button', { name: 'Змінити статус' }).click();
  check((await card.getByRole('option').count()) === 8, 'picker offers 8 statuses');
  await card.getByRole('option', { name: 'Призупинено' }).click();
  await page.getByText('Статус: Призупинено').waitFor({ timeout: 5000 });
  check(count(calls, 'PATCH /rest/v1/projects') === 1, 'status saved with one PATCH');
  const badgeOk = await card.getByText('Призупинено').first().waitFor({ timeout: 5000 }).then(() => true, () => false);
  if (!badgeOk) console.log('card text:', await card.innerText());
  check(badgeOk, 'badge shows new status');
  await card.getByRole('button', { name: /Історія статусів/ }).click();
  const histOk = await card.getByText('В роботі → Призупинено').waitFor({ timeout: 5000 }).then(() => true, () => false);
  if (!histOk) console.log('card text:', await card.innerText());
  check(histOk, 'history shows transition');

  await card.getByLabel('Завершення').fill(`${y}-${mo}-01`);
  await card.getByRole('button', { name: 'Зберегти терміни' }).click();
  check(await page.getByText('Дата завершення не може бути раніше початку').isVisible(), 'end before start rejected');
  check(count(calls, 'PATCH /rest/v1/projects') === 1, 'invalid dates not sent');
  await card.getByLabel('Завершення').fill(`${y}-${mo}-25`);
  await card.getByRole('button', { name: 'Зберегти терміни' }).click();
  await page.getByText('Терміни збережено').waitFor({ timeout: 5000 });
  check(count(calls, 'PATCH /rest/v1/projects') === 2, 'valid dates saved');

  await card.getByRole('link', { name: 'Додати подію' }).click();
  await page.waitForURL('**/calendar?project=p1**');
  const form = page.getByLabel('Форма події');
  await form.waitFor();
  await form.locator('#ev-project option[value="p1"]').waitFor({ state: 'attached' });
  check((await form.getByLabel('Об’єкт').inputValue()) === 'p1', 'event form preselects the object');
  await form.getByLabel('Назва').fill('Завезти плитку');
  await form.getByLabel('Початок').fill('10:00');
  await form.getByLabel('Кінець').fill('09:00');
  await form.getByRole('button', { name: 'Зберегти' }).click();
  check(await form.getByText('Кінець не може бути раніше початку').isVisible(), 'event time order validated');
  check(count(calls, 'POST /rest/v1/calendar_events') === 0, 'invalid event not sent');
  await form.getByLabel('Кінець').fill('11:30');
  await form.getByLabel('Тип').selectOption('delivery');
  await form.getByRole('button', { name: 'Зберегти' }).click();
  await page.getByText('Подію збережено').waitFor({ timeout: 5000 });
  const dayList = page.getByLabel('Події дня');
  check(await dayList.getByText('Завезти плитку').isVisible(), 'event appears in the day agenda');
  check(await dayList.getByText('10:00–11:30 · Доставка · Квартира, вул. Шевченка, 12').isVisible(), 'event shows time, type and object');
  check(count(calls, 'POST /rest/v1/calendar_events') === 1, 'one insert');

  await dayList.getByRole('button', { name: 'Позначити як виконане' }).click();
  await dayList.getByRole('button', { name: 'Позначити як невиконане' }).waitFor({ timeout: 5000 });
  check(true, 'event marked done');

  await dayList.getByRole('button', { name: 'Редагувати «Завезти плитку»' }).click();
  await form.getByLabel('Назва').fill('Завезти плитку і клей');
  await form.getByRole('button', { name: 'Зберегти' }).click();
  await dayList.getByText('Завезти плитку і клей').waitFor({ timeout: 5000 });
  check(true, 'event edited');

  await dayList.getByRole('button', { name: 'Видалити «Завезти плитку і клей»' }).click();
  await page.getByText('Подію переміщено в кошик').waitFor({ timeout: 5000 });
  check(!(await page.getByText('Завезти плитку і клей').isVisible()), 'deleted event leaves the agenda (soft delete)');

  await page.locator(`[data-date="${y}-${mo}-10"]`).click();
  check(await page.getByText('Об’єкт · Призупинено').isVisible(), 'object work span shown on its dates');
  check(errors.length === 0, `no page errors on object/calendar (${errors.join('; ')})`);
  await ctx.close();
}

// 3. Database without the stage 8 migration: clear messages, legacy fallback
{
  const newOnly = ['new', 'awaiting_approval', 'planned', 'paused', 'archived'];
  const { ctx, page, errors, calls } = await open({
    reject: {
      calendar_events: { status: 404, json: { code: 'PGRST205', message: "Could not find the table 'public.calendar_events' in the schema cache" } },
      'PATCH projects': (body) =>
        newOnly.includes(body.status)
          ? { status: 400, json: { code: '23514', message: 'new row violates check constraint "projects_status_check"' } }
          : null,
    },
  });
  await page.goto(`${base}/calendar`, { waitUntil: 'networkidle' });
  check(await page.getByText('Календар запрацює після застосування міграції', { exact: false }).isVisible(), 'calendar explains missing migration');
  check(await page.getByRole('button', { name: 'Подія' }).isDisabled(), 'add-event disabled until migration');

  await page.goto(`${base}/projects/p1`, { waitUntil: 'networkidle' });
  const card = page.getByLabel('Статус і терміни');
  await card.getByRole('button', { name: 'Змінити статус' }).click();
  await card.getByRole('option', { name: 'Призупинено' }).click();
  check(await page.getByText('Цей статус стане доступним після оновлення бази').waitFor({ timeout: 5000 }).then(() => true, () => false), 'unsupported status explained');
  await card.getByRole('option', { name: 'Нове' }).click();
  await page.getByText('Статус: Нове').waitFor({ timeout: 5000 });
  check(count(calls, 'PATCH /rest/v1/projects') === 3, '"Нове" retried as legacy "draft"');
  check(errors.length === 0, `no page errors without migration (${errors.join('; ')})`);
  await ctx.close();
}

await browser.close();
console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
