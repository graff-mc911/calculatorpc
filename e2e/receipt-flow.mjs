// Receipt scan: AI result → review → duplicate warning before saving; file hash stored.
// Usage: node e2e/receipt-flow.mjs <baseUrl>
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { installSupabaseMock } from './mockSupabase.mjs';

const base = process.argv[2] || 'http://localhost:4173';
const fixture = fileURLToPath(new URL('./fixtures/room.jpg', import.meta.url));
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
let failed = 0;
let passed = 0;
const check = (c, m) => (c ? (passed++, console.log(`OK: ${m}`)) : (failed++, console.error(`FAIL: ${m}`)));
const wait = (loc, timeout = 20000) => loc.waitFor({ timeout }).then(() => true, () => false);

const U = '11111111-1111-4111-8111-111111111111';
const aiData = {
  ok: true,
  data: {
    date: '2026-12-05', total_amount: 121, currency: 'EUR', merchant: 'LEROY MERLIN', category: 'materials',
    payment_method: 'card', receipt_number: 'T-0042/1188', items: 'Cemento cola: 60.5\nLlana: 60.5',
    vat_rate: 21, vat_amount: 21, amount_net: 100, warnings: [],
  },
};

async function scan(existing) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  const errors = [];
  // the on-device OCR worker is loaded from a CDN that this test blocks on purpose
  page.on('pageerror', (e) => { if (!/tesseract/i.test(e.message)) errors.push(e.message); });
  page.on('dialog', (d) => d.accept());
  // on-device OCR downloads language data from a CDN; keep the test offline and deterministic
  await page.route(/tesseract|traineddata|jsdelivr|unpkg/, (r) => r.abort());
  const calls = [];
  const bodies = [];
  await installSupabaseMock(page, {
    calls,
    stateful: true,
    tables: { expense_documents: existing, receipts: [] },
    functions: { 'recognize-receipt': { json: aiData } },
  });
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().includes('/rest/v1/expense_documents')) bodies.push(JSON.parse(r.postData() || '{}'));
  });
  await page.goto(`${base}/scan`, { waitUntil: 'networkidle' });
  await page.locator('input[type=file][multiple]').setInputFiles(fixture);
  await page.getByRole('button', { name: 'Пропустити обрізку' }).click();
  const accept = page.getByRole('button', { name: 'Прийняти' });
  const reviewed = await wait(accept, 40000);
  if (reviewed) await accept.click();
  return { ctx, page, errors, calls, bodies, reviewed };
}

// 1. Same receipt already saved → warning, then user can still close without saving
{
  const existing = [{ id: 'x1', user_id: U, vendor_name: 'Leroy Merlin España', document_number: 'T 0042 1188', document_date: '2026-12-05', total_amount: 121, deleted_at: null }];
  const { ctx, page, errors, calls, reviewed } = await scan(existing);
  check(reviewed, 'AI result reaches the review screen');
  const warn = page.getByLabel('Можливий дублікат');
  check(await wait(warn, 10000), 'duplicate warning shown before saving');
  check(await warn.getByText('Той самий чек: Leroy Merlin España', { exact: false }).isVisible(), 'warning names the saved receipt and level');
  check(await warn.getByText('той самий номер чека', { exact: false }).isVisible(), 'warning explains why');
  check(!calls.includes('POST /rest/v1/expense_documents'), 'nothing saved until the user decides');
  check(calls.includes('POST /functions/v1/recognize-receipt'), 'recognition went through the server function');
  check(errors.length === 0, `no page errors (${errors.join('; ')})`);
  await ctx.close();
}

// 2. New receipt → no warning; saving stores the file hash
{
  const existing = [{ id: 'x2', user_id: U, vendor_name: 'Bricomart', document_number: '9', document_date: '2026-12-05', total_amount: 121, deleted_at: null }];
  const { ctx, page, errors, bodies, reviewed } = await scan(existing);
  check(reviewed, 'second scan reaches review');
  await page.getByRole('button', { name: 'У загальну папку' }).waitFor({ timeout: 10000 });
  check(!(await page.getByLabel('Можливий дублікат').isVisible()), 'different shop with same amount is not flagged');
  await page.getByRole('button', { name: 'У загальну папку' }).click();
  check(await wait(page.getByText('Чек збережено в документи витрат'), 10000), 'receipt saved');
  check(/^[0-9a-f]{64}$/.test(bodies[0]?.file_sha256 || ''), 'file SHA-256 saved with the document');
  check(bodies[0]?.total_amount === 121 && bodies[0]?.vendor_name === 'LEROY MERLIN', 'recognised values saved');
  check(errors.length === 0, `no page errors (${errors.join('; ')})`);
  await ctx.close();
}

// 3. Same file scanned again → warned before spending another AI request
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  const dialogs = [];
  page.on('dialog', (d) => {
    dialogs.push(d.message());
    d.dismiss();
  });
  const { createHash } = await import('node:crypto');
  const { readFileSync } = await import('node:fs');
  const hash = createHash('sha256').update(readFileSync(fixture)).digest('hex');
  const calls = [];
  await installSupabaseMock(page, {
    calls,
    stateful: true,
    tables: { expense_documents: [{ id: 'x3', user_id: U, vendor_name: 'Leroy Merlin', document_date: '2026-12-01', total_amount: 50, file_sha256: hash, deleted_at: null }] },
    functions: { 'recognize-receipt': { json: aiData } },
  });
  await page.goto(`${base}/scan`, { waitUntil: 'networkidle' });
  await page.locator('input[type=file][multiple]').setInputFiles(fixture);
  await page.getByRole('button', { name: 'Пропустити обрізку' }).click();
  await page.waitForTimeout(1500);
  check(dialogs.some((m) => m.includes('Цей файл уже збережено')), 'same file detected by hash');
  check(!calls.includes('POST /functions/v1/recognize-receipt'), 'declined → no AI request spent');
  await ctx.close();
}

await browser.close();
console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
