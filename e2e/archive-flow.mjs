// Archive: trash restore / permanent delete, activity history, ZIP backup, soft delete of objects and clients.
// Usage: node e2e/archive-flow.mjs <baseUrl>
import { readFileSync } from 'node:fs';
import { unzipSync, strFromU8 } from 'fflate';
import { chromium } from 'playwright';
import { installSupabaseMock } from './mockSupabase.mjs';

const base = process.argv[2] || 'http://localhost:4173';
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
let failed = 0;
let passed = 0;
const check = (c, m) => (c ? (passed++, console.log(`OK: ${m}`)) : (failed++, console.error(`FAIL: ${m}`)));
const wait = (loc, timeout = 5000) => loc.waitFor({ timeout }).then(() => true, () => false);

const U = '11111111-1111-4111-8111-111111111111';
const t0 = '2026-12-01T10:00:00Z';
const proj = (id, name, deleted_at = null) => ({
  id, user_id: U, name, status: 'in_progress', currency: 'EUR', expense_budget: 0, address: null,
  client_id: null, client_name: null, notes: null, start_date: null, end_date: null, deleted_at,
  created_at: t0, updated_at: t0,
});
const tables = () => ({
  projects: [proj('p1', 'Квартира, вул. Шевченка, 12'), proj('p4', 'Дача в Ірпені', '2026-12-05T09:00:00Z')],
  clients: [
    { id: 'c1', user_id: U, name: 'Олександр Коваль', phone: '+34 600 000 001', deleted_at: null },
    { id: 'c2', user_id: U, name: 'Марія Шевченко', phone: null, deleted_at: '2026-12-04T09:00:00Z' },
  ],
  calendar_events: [{ id: 'e9', owner_id: U, title: 'Старий замір', kind: 'visit', event_date: '2026-11-01', deleted_at: '2026-12-03T09:00:00Z' }],
  project_files: [
    { id: 'f1', owner_id: U, project_id: 'p1', category: 'photo', storage_path: `${U}/p1/old.jpg`, original_name: 'old.jpg', size_bytes: 10, deleted_at: '2026-12-02T09:00:00Z' },
    { id: 'f2', owner_id: U, project_id: 'p1', category: 'photo', storage_path: `${U}/p1/kitchen.jpg`, original_name: 'kitchen.jpg', size_bytes: 8, deleted_at: null },
  ],
  activity_log: [
    { id: 2, entity: 'clients', entity_id: 'c1', action: 'created', label: 'Олександр Коваль', at: '2026-12-02T08:00:00Z' },
    { id: 1, entity: 'projects', entity_id: 'p1', action: 'created', label: 'Квартира, вул. Шевченка, 12', at: '2026-12-01T10:00:00Z' },
  ],
});

async function open(opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('dialog', (d) => d.accept());
  const calls = [];
  await installSupabaseMock(page, { calls, stateful: true, tables: tables(), ...opts });
  return { ctx, page, errors, calls };
}

// 1. Trash: list, restore, permanent delete (file removed from storage first)
{
  const { ctx, page, errors, calls } = await open();
  await page.goto(`${base}/profile`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Архів, кошик і резервна копія' }).click();
  await page.waitForURL('**/profile/archive');
  const trash = page.getByLabel('Кошик', { exact: true });
  check(await wait(trash), 'archive opens on the trash tab');
  check((await trash.locator('.m-row').count()) === 4, 'trash lists object, client, event and file');
  check(await trash.getByText('Об’єкт · видалено 05.12.2026', { exact: false }).isVisible(), 'item kind and deletion time shown');
  check(!(await trash.getByText('Квартира, вул. Шевченка, 12').isVisible()), 'live items are not in trash');

  await trash.getByRole('button', { name: 'Відновити «Дача в Ірпені»' }).click();
  check(await wait(page.getByText('Відновлено: Дача в Ірпені')), 'object restored');
  check(calls.includes('PATCH /rest/v1/projects'), 'restore clears deleted_at with PATCH');
  check(await page.waitForFunction(() => document.querySelectorAll('[aria-label="Кошик"] .m-row').length === 3, null, { timeout: 5000 }).then(() => true, () => false), 'restored item leaves the trash');

  await trash.getByRole('button', { name: 'Видалити назавжди «old.jpg»' }).click();
  check(await wait(page.getByText('Видалено назавжди: old.jpg')), 'file deleted permanently after confirmation');
  const iStorage = calls.findIndex((c) => c.startsWith('DELETE /storage/v1/object/project-files'));
  const iRow = calls.indexOf('DELETE /rest/v1/project_files');
  check(iStorage >= 0 && iRow > iStorage, 'stored file removed before its record');

  await page.goto(`${base}/projects`, { waitUntil: 'networkidle' });
  check(await page.getByText('Дача в Ірпені').isVisible(), 'restored object is back in the Objects list');
  check(errors.length === 0, `no page errors in trash (${errors.join('; ')})`);
  await ctx.close();
}

// 2. History tab
{
  const { ctx, page, errors } = await open();
  await page.goto(`${base}/profile/archive?tab=history`, { waitUntil: 'networkidle' });
  const list = page.getByLabel('Історія дій');
  check(await wait(list), 'history tab renders');
  check(await list.getByText('Клієнт «Олександр Коваль»').isVisible(), 'history shows entity and name');
  check(await list.getByText('створено', { exact: false }).first().isVisible(), 'history shows action');
  check(errors.length === 0, `no page errors in history (${errors.join('; ')})`);
  await ctx.close();
}

// 3. Backup ZIP
{
  const { ctx, page, errors } = await open();
  await page.goto(`${base}/profile/archive?tab=backup`, { waitUntil: 'networkidle' });
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 15000 }),
    page.getByRole('button', { name: 'Завантажити резервну копію' }).click(),
  ]);
  check(/^maistro-backup-\d{4}-\d{2}-\d{2}\.zip$/.test(download.suggestedFilename()), 'ZIP file name');
  const zip = unzipSync(new Uint8Array(readFileSync(await download.path())));
  const names = Object.keys(zip);
  check(names.includes('data/projects.json') && names.includes('csv/projects.csv'), 'ZIP has JSON and CSV');
  check(JSON.parse(strFromU8(zip['data/clients.json'])).length === 2, 'clients exported (incl. trash)');
  check(names.includes('files/Квартира, вул. Шевченка, 12/photo/kitchen.jpg'), 'live file included under object folder');
  check(!names.some((n) => n.endsWith('old.jpg')), 'trashed file not included');
  check(strFromU8(zip['files/Квартира, вул. Шевченка, 12/photo/kitchen.jpg']) === 'FAKEJPEG', 'file bytes downloaded');
  check(await wait(page.getByRole('status')), 'summary shown after download');
  check(errors.length === 0, `no page errors in backup (${errors.join('; ')})`);
  await ctx.close();
}

// 4. Deleting objects and clients moves them to trash; old database falls back to permanent delete
{
  const { ctx, page, errors, calls } = await open();
  await page.goto(`${base}/clients`, { waitUntil: 'networkidle' });
  check(!(await page.getByText('Марія Шевченко').isVisible()), 'trashed client hidden from Clients');
  await page.getByRole('button', { name: 'Видалити Олександр Коваль' }).click();
  await page.getByRole('button', { name: /Видалити/ }).last().click();
  check(await wait(page.getByText('Клієнта переміщено в кошик', { exact: false })), 'client moved to trash');
  check(calls.includes('PATCH /rest/v1/clients') && !calls.includes('DELETE /rest/v1/clients'), 'client soft-deleted, not deleted');

  await page.goto(`${base}/projects/p1`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'More' }).click();
  await page.getByRole('button', { name: 'Видалити об’єкт' }).click();
  check(await wait(page.getByText('Об’єкт переміщено в кошик', { exact: false })), 'object moved to trash from its page');
  check(!calls.includes('DELETE /rest/v1/projects'), 'object not deleted permanently');
  check(errors.length === 0, `no page errors when trashing (${errors.join('; ')})`);
  await ctx.close();
}
{
  const { ctx, page, calls } = await open({
    reject: { 'PATCH projects': { status: 400, json: { code: 'PGRST204', message: "Could not find the 'deleted_at' column of 'projects' in the schema cache" } } },
  });
  await page.goto(`${base}/projects/p1`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'More' }).click();
  await page.getByRole('button', { name: 'Видалити об’єкт' }).click();
  check(await wait(page.getByText('Об’єкт видалено')), 'without migration: previous permanent delete still works');
  check(calls.includes('DELETE /rest/v1/projects'), 'fallback used DELETE');
  await ctx.close();
}

await browser.close();
console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
