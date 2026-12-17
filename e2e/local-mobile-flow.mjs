// Phone-sized end-to-end path on a REAL local Supabase stack (no mocks):
//   sign up → test login → new object → calculator estimate → save to object → reload / new session →
//   export estimate PDF; then a second account sees none of it in the UI.
// The app must be built with VITE_SUPABASE_URL/VITE_SUPABASE_ANON_KEY of the local stack
// (see db-test/local-stack.sh). Synthetic data only; fresh e-mails on every run.
// Usage: node e2e/local-mobile-flow.mjs http://localhost:4180
import { readFileSync } from 'node:fs';
import { chromium, devices } from 'playwright';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

const base = process.argv[2] || 'http://localhost:4180';
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
let failed = 0;
let passed = 0;
const check = (c, m) => (c ? (passed++, console.log(`OK: ${m}`)) : (failed++, console.error(`FAIL: ${m}`)));
const run = Date.now().toString(36);
// isVisible() does not wait; data arrives from a real server, so wait up to 10 s for it.
const shots = process.env.SCREENSHOTS; // optional folder for phone screenshots
const shot = (page, name) => (shots ? page.screenshot({ path: `${shots}/${name}.png` }) : null);
const visible = (loc) => loc.waitFor({ state: 'visible', timeout: 10000 }).then(() => true, () => false);
const PASSWORD = 'Test1234pass';
const OBJECT = `Тестова кухня ${run}`;
const phone = { ...devices['iPhone 13'], locale: 'uk-UA', acceptDownloads: true };

async function open() {
  const ctx = await browser.newContext(phone);
  const page = await ctx.newPage();
  const errors = [];
  const failedApi = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('dialog', (d) => d.accept());
  page.on('response', (r) => {
    if (r.status() >= 500 || (r.status() >= 400 && r.url().includes('/auth/v1/'))) failedApi.push(`${r.status()} ${r.url().split('?')[0]}`);
  });
  return { ctx, page, errors, failedApi };
}

async function signUp(email, name) {
  const { ctx, page, failedApi } = await open();
  await page.goto(`${base}/signup`, { waitUntil: 'networkidle' });
  await page.getByLabel('Ім’я та прізвище').fill(name);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Пароль', { exact: true }).fill(PASSWORD);
  await page.getByLabel('Повторіть пароль').fill(PASSWORD);
  await page.locator('input[type=checkbox]').check();
  await page.getByRole('button', { name: 'Створити акаунт' }).click();
  await page.waitForURL((u) => u.pathname === '/', { timeout: 15000 }).catch(() => {});
  check(new URL(page.url()).pathname === '/' && failedApi.length === 0, `sign-up ${email} lands on home (${failedApi.join('; ') || 'no auth errors'})`);
  await ctx.close();
}

async function logIn(email) {
  const o = await open();
  await o.page.goto(`${base}/projects`, { waitUntil: 'networkidle' });
  check(new URL(o.page.url()).pathname === '/login', 'signed-out phone is sent to /login');
  await o.page.getByLabel('Email').fill(email);
  await o.page.getByLabel('Пароль').fill(PASSWORD);
  await o.page.getByRole('button', { name: 'Увійти' }).click();
  await o.page.waitForURL((u) => u.pathname !== '/login', { timeout: 15000 }).catch(() => {});
  check(new URL(o.page.url()).pathname !== '/login', `test login ${email}`);
  return o;
}

async function pdfText(bytes) {
  const doc = await getDocument({ data: new Uint8Array(bytes), useSystemFonts: false }).promise;
  let out = '';
  for (let i = 1; i <= doc.numPages; i++) {
    const c = await (await doc.getPage(i)).getTextContent();
    out += c.items.map((it) => it.str).join(' ') + '\n';
  }
  return out;
}

const emailA = `mobile-a-${run}@example.test`;
const emailB = `mobile-b-${run}@example.test`;
await signUp(emailA, 'Тест Майстер А');

// 1. Test login → new object
const a = await logIn(emailA);
{
  const { page } = a;
  await page.goto(`${base}/`, { waitUntil: 'networkidle' });
  await page.getByText('Новий об’єкт').first().click();
  const inputs = page.locator('input');
  await inputs.nth(0).fill(OBJECT);
  await inputs.nth(1).fill('Клієнт Тест А');
  await inputs.nth(2).fill('вул. Тестова, 1');
  await page.getByRole('button', { name: 'Зберегти' }).click();
  await page.waitForURL('**/projects/*', { timeout: 10000 }).catch(() => {});
  check(/\/projects\/[0-9a-f-]{36}$/.test(page.url()), 'object created in the database (real uuid in URL)');
  check(await visible(page.getByRole('heading', { name: OBJECT })), 'object page shows the new object');
  await shot(page, '1-object-created');
}
const objectUrl = a.page.url();

// 2. Calculator: code computes quantities and prices (no AI), save into the object
{
  const { page, failedApi } = a;
  await page.goto(`${base}/calculator`, { waitUntil: 'networkidle' });
  const field = (label) => page.locator('label', { hasText: label }).locator('input').first();
  await page.getByRole('button', { name: 'Стяжка', exact: true }).click();
  await field('Довжина').fill('4,2');
  await field('Ширина').fill('3,6');
  await field('Товщина').fill('5');
  await field('Ціна роботи').fill('12');
  await page.getByRole('button', { name: 'Розрахувати' }).click();
  await page.getByPlaceholder('€/уп.').fill('6,50');
  await page.getByPlaceholder('€/уп.').blur();
  await page.waitForTimeout(200);
  check(await page.getByText('15,12 м²').first().isVisible(), 'area 4,2 × 3,6 = 15,12 m²');
  check(await page.getByText('64 × мішок 25 кг', { exact: false }).isVisible(), 'screed mix: 64 bags');
  const total = await page.locator('.m-row', { hasText: 'Загальний кошторис' }).textContent();
  check(/597,44/.test(total || ''), `estimate 416,00 + 181,44 = 597,44 € (${total})`);
  await page.locator('.m-row', { hasText: 'Загальний кошторис' }).scrollIntoViewIfNeeded();
  await shot(page, '2-calculator-estimate');
  await page.locator('select').selectOption({ label: OBJECT });
  await page.getByRole('button', { name: 'Зберегти результат' }).click();
  await page.getByText('Збережено в об’єкт').waitFor({ timeout: 10000 }).catch(() => {});
  check(await page.getByText('Збережено в об’єкт').isVisible() && failedApi.length === 0, `saved into the object (${failedApi.join('; ') || 'no server errors'})`);
}

// 3. Reload the object page, then a brand-new session on another "phone"
const expectLines = async (page, label) => {
  check(await visible(page.getByText('Ціна об’єкта')), `${label}: object money card`);
  check(await visible(page.getByText('15,12 m2 × 12 €')), `${label}: labour line 15,12 × 12 €`);
  check(await visible(page.getByText('64 уп. × 6,50 €')), `${label}: material line 64 × 6,50 €`);
  check(await visible(page.getByText('597,44 €').first()), `${label}: object price 597,44 €`);
};
await a.page.goto(objectUrl, { waitUntil: 'networkidle' });
await a.page.reload({ waitUntil: 'networkidle' });
await expectLines(a.page, 'after reload');
check(a.errors.length === 0, `no page errors in session 1 (${a.errors.join('; ')})`);
await a.ctx.close();

const a2 = await logIn(emailA);
{
  const { page } = a2;
  await page.goto(`${base}/projects`, { waitUntil: 'networkidle' });
  await page.getByText(OBJECT).first().click();
  await page.waitForURL('**/projects/*');
  await page.waitForLoadState('networkidle');
  await expectLines(page, 'new session');
  await page.getByText('15,12 m2 × 12 €').scrollIntoViewIfNeeded();
  await shot(page, '3-object-after-new-login');

  // 4. Export the estimate PDF (client and internal)
  for (const [button, prefix] of [['Для клієнта', 'estimate'], ['Внутрішній звіт', 'cost']]) {
    await page.getByRole('button', { name: 'More' }).click();
    await page.getByRole('button', { name: 'PDF кошторис' }).click();
    const [dl] = await Promise.all([
      page.waitForEvent('download', { timeout: 30000 }).catch(() => null),
      page.getByRole('button', { name: button, exact: true }).click(),
    ]);
    check(!!dl, `${button}: PDF downloaded`);
    if (!dl) continue;
    const bytes = readFileSync(await dl.path());
    check(bytes.subarray(0, 5).toString() === '%PDF-', `${button}: valid PDF header`);
    check(new RegExp(`^${prefix}-testova-kukhnia-[a-z0-9]+\\.pdf$`).test(dl.suggestedFilename()), `${button}: readable ASCII file name (${dl.suggestedFilename()})`);
    const txt = await pdfText(bytes);
    check(txt.includes(OBJECT) && txt.includes('Клієнт Тест А'), `${button}: PDF names object and client (Cyrillic text intact)`);
    check(txt.includes('15,12') && txt.includes('181,44') && txt.includes('416,00') && txt.includes('597,44'), `${button}: PDF has quantities and totals from the calculator`);
  }
  check(a2.errors.length === 0, `no page errors in session 2 (${a2.errors.join('; ')})`);
}
await a2.ctx.close();

// 5. Second account on a phone: sees none of A's objects, even by direct link
await signUp(emailB, 'Тест Майстер Б');
const b = await logIn(emailB);
{
  const { page } = b;
  await page.goto(`${base}/projects`, { waitUntil: 'networkidle' });
  check(!(await page.getByText(OBJECT).count()), 'B’s object list does not show A’s object');
  await page.goto(objectUrl, { waitUntil: 'networkidle' });
  await page.waitForTimeout(500);
  check(!(await page.getByText(OBJECT).count()) && !(await page.getByText('597,44').count()), 'B opening A’s object link sees no name or prices');
  await page.goto(`${base}/finance`, { waitUntil: 'networkidle' });
  check(!(await page.getByText('597,44').count()), 'B’s finance shows nothing of A');
}
await b.ctx.close();

await browser.close();
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
