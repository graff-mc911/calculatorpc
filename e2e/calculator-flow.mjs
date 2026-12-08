// Universal calculator UI checks with mocked Supabase + mocked ai-router. Usage: node e2e/calculator-flow.mjs <baseUrl>
import { chromium } from 'playwright';
import { installSupabaseMock } from './mockSupabase.mjs';

const base = process.argv[2] || 'http://localhost:4173';
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
let failed = 0;
let passed = 0;
const check = (c, m) => (c ? (passed++, console.log(`OK: ${m}`)) : (failed++, console.error(`FAIL: ${m}`)));

const aiReply = {
  result: {
    mode: 'calculator', work_type: 'screed', summary: 'Стяжка підлоги кімнати.',
    inputs: [
      { key: 'length', value: 4.2, unit: 'm', source: 'user' },
      { key: 'width', value: 3.6, unit: 'm', source: 'ai_estimate' },
    ],
    missing: [{ key: 'thickness', question: 'Яка товщина стяжки?' }, { key: 'width', question: 'Яка ширина кімнати?' }],
    visible_elements: [], suggested_works: ['screed'], safety_flags: [], answer: null,
  },
  usage: { input_tokens: 1, output_tokens: 1 },
};

async function open(opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const calls = [];
  await installSupabaseMock(page, { calls, ...opts });
  await page.goto(`${base}/calculator`, { waitUntil: 'networkidle' });
  return { ctx, page, errors, calls };
}
const field = (page, label) => page.locator('label', { hasText: label }).locator('input').first();

// 1. Manual: pick work, enter dimensions → local calc, no AI request
{
  const { ctx, page, errors, calls } = await open();
  for (const b of ['Зробити фото', 'Завантажити фото', 'Додати креслення', 'Ввести розміри', 'Описати завдання', 'Голосове введення', 'Розрахувати']) {
    check(await page.getByRole('button', { name: b }).count() > 0, `button "${b}" present`);
  }
  await page.getByRole('button', { name: 'Стяжка', exact: true }).click();
  await page.getByRole('button', { name: 'Розрахувати' }).click();
  check(await page.getByText('Бракує даних', { exact: false }).isVisible(), 'missing fields reported instead of guessing');
  await field(page, 'Довжина').fill('4,2');
  await field(page, 'Ширина').fill('3,6');
  await field(page, 'Товщина').fill('5');
  await field(page, 'Ціна роботи').fill('12');
  await page.getByRole('button', { name: 'Розрахувати' }).click();
  check(await page.getByText('15,12 м²').first().isVisible(), 'area 15,12 m² shown');
  check(await page.getByText('64 × мішок 25 кг', { exact: false }).isVisible(), '64 bags of screed mix');
  check(!calls.some((c) => c.includes('ai-router')), 'no AI call when numbers are complete');
  // material price → total updates
  await page.getByPlaceholder('€/уп.').fill('6,50');
  await page.getByPlaceholder('€/уп.').blur();
  await page.waitForTimeout(200);
  const total = await page.locator('.m-row', { hasText: 'Загальний кошторис' }).textContent();
  check(/597,44/.test(total || ''), `total = 416.00 + 181.44 = 597.44 (${total})`);
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }).catch(() => null), page.getByRole('button', { name: 'Кошторис PDF' }).click()]);
  check(!!dl && dl.suggestedFilename().endsWith('.pdf'), 'estimate PDF downloaded');
  if (dl) { const p = await dl.path(); const fs = await import('node:fs'); check(fs.statSync(p).size > 5000, 'PDF non-trivial size'); }
  await page.locator('select').selectOption({ index: 1 });
  await page.getByRole('button', { name: 'Зберегти результат' }).click();
  await page.getByText('Збережено в об’єкт').waitFor({ timeout: 5000 }).catch(() => {});
  check(calls.filter((c) => c === 'POST /rest/v1/project_work_items').length === 2, 'saved labor + material lines to object');
  check(errors.length === 0, `no page errors (${errors.join('; ')})`);
  await page.screenshot({ path: '/tmp/calc-result.png', fullPage: true });
  await ctx.close();
}

// 2. AI path: description → user numbers filled, AI estimate kept separate, missing asked
{
  const { ctx, page, errors, calls } = await open({ functions: { 'ai-router': { json: aiReply } } });
  await page.getByPlaceholder('Напр.', { exact: false }).fill('Стяжка в кімнаті довжиною 4,2 м');
  await page.getByRole('button', { name: 'Розрахувати' }).click();
  await page.getByText('Припущення ШІ', { exact: false }).waitFor({ timeout: 5000 }).catch(() => {});
  check(calls.includes('POST /functions/v1/ai-router'), 'AI router called for free-text task');
  check(await field(page, 'Довжина').inputValue() === '4.2', 'user-stated length filled');
  check(await field(page, 'Ширина').inputValue() === '', 'AI-estimated width NOT filled as a measurement');
  check(await page.getByText('Ширина ≈ 3,6 м').isVisible(), 'AI estimate shown separately');
  check(await page.getByText('Яка товщина стяжки?').isVisible(), 'AI question for missing thickness shown');
  await page.getByRole('button', { name: 'Використати' }).click();
  check(await field(page, 'Ширина').inputValue() === '3.6', 'estimate accepted only on user action');
  await page.getByPlaceholder('Напр.', { exact: false }).fill('');
  await field(page, 'Товщина').fill('5');
  await page.getByRole('button', { name: 'Розрахувати' }).click();
  check(await page.getByText('15,12 м²').first().isVisible(), 'result after filling missing data');
  check(errors.length === 0, `no page errors (${errors.join('; ')})`);
  await ctx.close();
}

// 3. AI errors are shown in plain words
{
  const { ctx, page } = await open({ functions: { 'ai-router': { status: 402, json: { error: 'no_subscription' } } } });
  await page.getByPlaceholder('Напр.', { exact: false }).fill('Пофарбувати кімнату');
  await page.getByRole('button', { name: 'Розрахувати' }).click();
  await page.getByText('MAISTRO PRO', { exact: false }).waitFor({ timeout: 5000 }).catch(() => {});
  check(await page.getByText('доступні з підпискою MAISTRO PRO', { exact: false }).isVisible(), '402 → subscription message');
  await ctx.close();
}

await browser.close();
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
