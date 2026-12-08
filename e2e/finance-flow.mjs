// Finance: exact totals per period from all money sources, no double counting, VAT, tax reserve.
// Usage: node e2e/finance-flow.mjs <baseUrl>
import { chromium } from 'playwright';
import { installSupabaseMock } from './mockSupabase.mjs';

const base = process.argv[2] || 'http://localhost:4173';
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
let failed = 0;
let passed = 0;
const check = (c, m) => (c ? (passed++, console.log(`OK: ${m}`)) : (failed++, console.error(`FAIL: ${m}`)));
const norm = (s) => (s || '').replace(/\s| | /g, '');

const now = new Date();
const y = now.getFullYear();
const mo = String(now.getMonth() + 1).padStart(2, '0');
const U = '11111111-1111-4111-8111-111111111111';
const tables = {
  invoices: [
    { id: 'i1', user_id: U, status: 'paid', date: `${y}-${mo}-03`, total_gross: 1210, total_net: 1000, document_number: 'R-1', created_at: `${y}-${mo}-03` },
    { id: 'i2', user_id: U, status: 'sent', date: `${y}-${mo}-04`, total_gross: 2420, total_net: 2000, document_number: 'R-2', created_at: `${y}-${mo}-04` },
    { id: 'i3', user_id: U, status: 'draft', date: `${y}-${mo}-05`, total_gross: 999, created_at: `${y}-${mo}-05` },
    { id: 'i9', user_id: U, status: 'paid', date: `${y - 1}-06-01`, total_gross: 5000, created_at: `${y - 1}-06-01` },
  ],
  invoice_payments: [{ id: 'pay1', user_id: U, invoice_id: 'i2', amount: 1210, paid_at: `${y}-${mo}-06` }],
  project_prepayments: [{ id: 'pre1', user_id: U, project_id: 'p1', amount: 300, paid_at: `${y}-${mo}-02` }],
  expense_documents: [
    { id: 'd1', user_id: U, vendor_name: 'Mercadona', document_date: `${y}-${mo}-10`, total_amount: '17.59', vat_amount: 1.6, expense_category: 'other' },
    { id: 'd2', user_id: U, vendor_name: 'Leroy Merlin', document_date: `${y}-${mo}-11`, total_amount: 121, vat_amount: 21, expense_category: 'materials' },
  ],
  project_expenses: [
    { id: 'e1', user_id: U, project_id: 'p1', title: 'Mercadona', amount: 17.59, expense_date: `${y}-${mo}-10`, category: 'other' },
    { id: 'e2', user_id: U, project_id: 'p1', title: 'Плитка', amount: 121, expense_date: `${y}-${mo}-11`, category: 'materials' },
    { id: 'e3', user_id: U, project_id: 'p1', title: 'Цемент', amount: 0.1, expense_date: `${y}-${mo}-12`, category: 'materials' },
    { id: 'e4', user_id: U, project_id: 'p1', title: 'Пісок', amount: 0.2, expense_date: `${y}-${mo}-12`, category: 'materials' },
  ],
  receipts: [],
};
// income this month: 1210 (paid invoice) + 1210 (partial payment) + 300 (advance) = 2720,00
// expenses: 17,59 (merged once) + 121 (doc) + 121 (object expense, same day, other name → kept, flagged) + 0,10 + 0,20 = 259,89
// net = 2460,11 ; VAT out = 210 + 210 = 420 ; VAT in = 1,60 + 21 = 22,60 ; balance 397,40

const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await installSupabaseMock(page, { stateful: true, tables });
await page.goto(`${base}/finance`, { waitUntil: 'networkidle' });
await page.getByTestId('income').waitFor();
await page.waitForFunction(() => !document.querySelector('[data-testid=net]')?.textContent?.includes('…'));
check(norm(await page.getByTestId('income').textContent()) === '2720,00€', 'month income = paid invoice + partial payment + advance (draft excluded)');
check(norm(await page.getByTestId('expenses').textContent()) === '259,89€', 'month expenses exact to the cent, duplicate purchase counted once');
check(norm(await page.getByTestId('net').textContent()) === '2460,11€', 'net = income − expenses');
check(norm(await page.getByTestId('vat-balance').textContent()) === '397,40€', 'VAT to pay = output − input');
check(await page.getByText('Пораховано один раз (та сама покупка в двох місцях): 1.').isVisible(), 'merged duplicate reported');
check(await page.getByText('Leroy Merlin / Плитка', { exact: false }).isVisible(), 'same amount same day, different names → flagged for review');
const unpaidRow = norm(await page.getByRole('button', { name: /Неоплачені рахунки/ }).innerText());
check(unpaidRow.includes('1·1210,00€'), 'outstanding = 2420 − 1210 for one invoice (draft excluded)');

await page.getByLabel('Ставка податку на прибуток').fill('20');
// profit before VAT = (2720 − 420) − (259,89 − 22,60) = 2062,71 → 20 % = 412,54
check(norm(await page.getByTestId('tax-reserve').textContent()) === '412,54€', 'income tax reserve from the rate');
await page.reload({ waitUntil: 'networkidle' });
check((await page.getByLabel('Ставка податку на прибуток').inputValue()) === '20', 'tax rate remembered');

await page.getByRole('tab', { name: 'Рік' }).click();
check(norm(await page.getByTestId('income').textContent()) === '2720,00€', 'year view excludes last year');
await page.getByRole('button', { name: 'Попередній період' }).click();
check(norm(await page.getByTestId('income').textContent()) === '5000,00€', 'previous year shows last year');
check(await page.getByLabel('Витрати за категоріями').isHidden(), 'no category block when no expenses');
await page.getByRole('tab', { name: 'Місяць' }).click();
check(await page.getByLabel('Витрати за категоріями').getByText('Матеріали').isVisible(), 'category breakdown shown');

await page.goto(`${base}/`, { waitUntil: 'networkidle' });
await page.waitForTimeout(500);
const body = norm(await page.locator('body').innerText());
check(body.includes('Чистийзамісяць:2.460,11€'), 'Home uses the same net number');
check(errors.length === 0, `no page errors (${errors.join('; ')})`);

await browser.close();
console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
