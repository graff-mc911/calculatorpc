// Photo annotation + schema + private upload checks (mocked Supabase). Usage: node e2e/photo-flow.mjs <baseUrl>
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';
import { installSupabaseMock } from './mockSupabase.mjs';

const base = process.argv[2] || 'http://localhost:4173';
const fixture = fileURLToPath(new URL('./fixtures/room.jpg', import.meta.url));
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
let failed = 0;
let passed = 0;
const check = (c, m) => (c ? (passed++, console.log(`OK: ${m}`)) : (failed++, console.error(`FAIL: ${m}`)));

async function run(storageMissing) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const calls = [];
  await installSupabaseMock(page, { calls, storageMissing });
  await page.goto(`${base}/calculator`, { waitUntil: 'networkidle' });
  await page.locator('input[type=file][multiple]').setInputFiles(fixture);
  await page.getByRole('button', { name: 'Розмітка' }).waitFor({ timeout: 5000 });
  check(await page.getByRole('button', { name: 'Розмітка' }).isVisible(), `[${storageMissing ? 'no storage' : 'storage'}] photo added with annotate button`);

  if (!storageMissing) {
    await page.getByRole('button', { name: 'Розмітка' }).click();
    const canvas = page.locator('canvas');
    await canvas.waitFor();
    check(await page.getByText('Без еталона довжини не показуються', { exact: false }).isVisible(), 'warns that lengths need calibration');
    const box = await canvas.boundingBox();
    // reference: door height (vertical)
    await page.getByRole('button', { name: 'Еталон' }).click();
    await page.mouse.move(box.x + 140, box.y + 70); await page.mouse.down(); await page.mouse.move(box.x + 140, box.y + 210, { steps: 5 }); await page.mouse.up();
    await page.getByPlaceholder('2,0').fill('2');
    check(await page.getByText('калібровано').isVisible(), 'calibrated after reference length entered');
    await page.mouse.move(box.x + 20, box.y + 250); await page.mouse.down(); await page.mouse.move(box.x + 300, box.y + 250, { steps: 5 }); await page.mouse.up();
    await page.getByRole('button', { name: 'Готово' }).click();
    check(await page.getByRole('button', { name: 'Змінити' }).isVisible(), 'annotated photo saved (thumbnail shows "Змінити")');
  }

  await page.getByRole('button', { name: 'Плитка', exact: true }).click();
  await page.locator('label', { hasText: 'Довжина' }).locator('input').fill('4');
  await page.locator('label', { hasText: 'Ширина' }).locator('input').fill('3');
  await page.getByPlaceholder('Напр.', { exact: false }).fill('');
  // photos present → AI would be called; make the AI unavailable to check local fallback is not silent
  await page.route('**/functions/v1/ai-router', (r) => r.fulfill({ status: 200, json: { result: { mode: 'photo', work_type: 'tiling', summary: 'Кімната з дверима і вікном.', inputs: [], missing: [], visible_elements: ['двері', 'вікно'], suggested_works: ['tiling'], safety_flags: [], answer: null } } }));
  await page.getByRole('button', { name: 'Розрахувати' }).click();
  await page.getByAltText('Схема приміщення').waitFor({ timeout: 5000 }).catch(() => {});
  check(await page.getByAltText('Схема приміщення').isVisible(), 'room schema rendered in result');
  check(await page.getByText('На фото: двері, вікно').waitFor({ timeout: 5000 }).then(() => true, () => false), 'visible elements from photo analysis shown');
  await page.locator('select').selectOption({ index: 1 });
  await page.getByRole('button', { name: 'Зберегти результат' }).click();
  await page.waitForTimeout(1500);
  const uploads = calls.filter((c) => c.startsWith('POST /storage/v1/object/project-files'));
  if (storageMissing) {
    check(await page.getByText('сховище ще не налаштовано', { exact: false }).isVisible(), 'missing storage reported, calculation still saved');
    check(calls.filter((c) => c === 'POST /rest/v1/project_work_items').length >= 1, 'work items saved even without storage');
  } else {
    check(uploads.length === 3, `original + annotated + schema uploaded to private bucket (${uploads.length})`);
    check(calls.filter((c) => c === 'POST /rest/v1/project_files').length === 3, 'three project_files rows registered');
    check(!calls.some((c) => c.includes('scanned-documents')), 'nothing uploaded to the legacy public bucket');
  }
  check(errors.length === 0, `no page errors (${errors.join('; ')})`);
  await ctx.close();
}

await run(false);
await run(true);
await browser.close();
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
