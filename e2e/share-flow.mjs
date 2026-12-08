// «Поділитися»: system share sheet with the file, cancel = nothing happens, unsupported = file saved.
// Usage: node e2e/share-flow.mjs <baseUrl>
import { chromium } from 'playwright';
import { installSupabaseMock } from './mockSupabase.mjs';

const base = process.argv[2] || 'http://localhost:4173';
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
let failed = 0;
let passed = 0;
const check = (c, m) => (c ? (passed++, console.log(`OK: ${m}`)) : (failed++, console.error(`FAIL: ${m}`)));

const U = '11111111-1111-4111-8111-111111111111';
const y = new Date().getFullYear();
const tables = {
  projects: [{ id: 'p1', user_id: U, name: 'Квартира', client_name: 'Коваль', status: 'in_progress', currency: 'EUR', expense_budget: 0, deleted_at: null, created_at: `${y}-01-02`, updated_at: `${y}-01-02` }],
  project_work_items: [{ id: 'w1', project_id: 'p1', user_id: U, title: 'Плитка', group_key: '', quantity: 10, unit: 'm2', unit_price: 30, sort_order: 0 }],
  invoices: [], expense_documents: [], receipts: [], invoice_payments: [], project_expenses: [], project_prepayments: [],
};

/** mode: 'ok' | 'cancel' | 'none' (no Web Share support) */
async function open(mode) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript((m) => {
    window.__shared = [];
    if (m === 'none') {
      Object.defineProperty(navigator, 'share', { value: undefined, configurable: true });
      Object.defineProperty(navigator, 'canShare', { value: undefined, configurable: true });
      return;
    }
    navigator.canShare = (d) => !!d?.files?.length && d.files.every((f) => f.type === 'application/pdf');
    navigator.share = async (d) => {
      window.__shared.push({ names: (d.files || []).map((f) => f.name), types: (d.files || []).map((f) => f.type), size: d.files?.[0]?.size, title: d.title });
      if (m === 'cancel') throw new DOMException('cancelled', 'AbortError');
    };
  }, mode);
  await installSupabaseMock(page, { stateful: true, tables });
  let downloads = 0;
  page.on('download', () => (downloads += 1));
  return { ctx, page, errors, downloads: () => downloads };
}

// 1. Finance report: shared through the system sheet
{
  const { ctx, page, errors, downloads } = await open('ok');
  await page.goto(`${base}/finance`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Поділитися звітом (PDF)' }).click();
  await page.getByText('Надіслано').waitFor({ timeout: 15000 });
  const shared = await page.evaluate(() => window.__shared);
  check(shared.length === 1 && shared[0].types[0] === 'application/pdf' && shared[0].size > 1000, 'report PDF passed to the share sheet');
  check(shared[0].title.startsWith('Фінансовий звіт'), 'share title describes the file');
  check(downloads() === 0, 'nothing downloaded when shared');
  check(errors.length === 0, `no page errors (${errors.join('; ')})`);
  await ctx.close();
}
// 2. User cancels the sheet: no download, no error
{
  const { ctx, page, errors, downloads } = await open('cancel');
  await page.goto(`${base}/projects/p1`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'More' }).click();
  await page.getByRole('button', { name: 'PDF кошторис' }).click();
  await page.getByRole('button', { name: 'Поділитися актом' }).click();
  await page.waitForFunction(() => window.__shared.length === 1, null, { timeout: 15000 });
  await page.waitForTimeout(500);
  check((await page.evaluate(() => window.__shared[0].names[0])).startsWith('A-'), 'act offered to the share sheet');
  check(downloads() === 0, 'cancel does not download');
  check(!(await page.getByText('Не вдалося').isVisible()), 'cancel shows no error');
  check(errors.length === 0, `no page errors (${errors.join('; ')})`);
  await ctx.close();
}
// 3. No Web Share support: the file is saved instead
{
  const { ctx, page, errors } = await open('none');
  await page.goto(`${base}/finance`, { waitUntil: 'networkidle' });
  const [d] = await Promise.all([
    page.waitForEvent('download', { timeout: 15000 }),
    page.getByRole('button', { name: 'Поділитися звітом (PDF)' }).click(),
  ]);
  check(d.suggestedFilename().endsWith('.pdf'), 'unsupported browser: PDF saved');
  check(await page.getByText('Файл збережено на пристрій').isVisible(), 'user told the file was saved');
  check(errors.length === 0, `no page errors (${errors.join('; ')})`);
  await ctx.close();
}

await browser.close();
console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
