// Stage 15: production CSP really applies, blocks injected code, allows the app's own needs;
// receipt files are opened through signed URLs; OCR code is served from our own origin.
import { chromium } from 'playwright';
import { installSupabaseMock, enforceProductionCsp, PRODUCTION_CSP, SUPABASE_REF } from './mockSupabase.mjs';

const BASE = process.argv[2] || 'http://localhost:4173';
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
let passed = 0;
let failed = 0;
const check = (c, m) => (c ? (passed++, console.log(`OK: ${m}`)) : (failed++, console.error(`FAIL: ${m}`)));
const U = '11111111-1111-4111-8111-111111111111';
const SB = `https://${SUPABASE_REF}.supabase.co`;

{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await installSupabaseMock(page, { loggedIn: false });
  const res = await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' });
  check((res.headers()['content-security-policy'] || '') === PRODUCTION_CSP, 'document served with the production CSP');
  check(['dark', 'light'].includes(await page.evaluate(() => document.documentElement.dataset.theme)), 'hashed inline theme script still runs');
  check(errors.length === 0, `app loads without CSP violations (${errors.join('; ')})`);

  await page.evaluate(() => {
    const s = document.createElement('script');
    s.textContent = 'window.__pwned = 1';
    document.head.appendChild(s);
  });
  await page.waitForTimeout(200);
  check((await page.evaluate(() => window.__pwned)) === undefined, 'injected inline script blocked');
  check(errors.some((e) => /CSP violation: script-src/.test(e)), 'violation reported');
  // eval(): DevTools-evaluated code is exempt from CSP, so this is asserted statically
  // (no 'unsafe-eval' in script-src) by scripts/verify-security.mts.
  const extBlocked = await page.evaluate(
    () =>
      new Promise((r) => {
        const s = document.createElement('script');
        s.src = 'https://cdn.jsdelivr.net/npm/left-pad@1.3.0/index.js';
        s.onload = () => r(false);
        s.onerror = () => r(true);
        document.head.appendChild(s);
      }),
  );
  check(extBlocked, 'third-party script blocked');

  const workerOk = await page.evaluate(
    () =>
      new Promise((r) => {
        fetch('/vendor/tesseract/worker.min.js').then((x) => r(x.ok && x.headers.get('content-type')?.includes('javascript')), () => r(false));
      }),
  );
  check(workerOk, 'OCR worker served from own origin');
  for (const f of ['tesseract-core-lstm.wasm.js', 'tesseract-core-simd-lstm.wasm.js', 'tesseract-core-relaxedsimd-lstm.wasm.js']) {
    check(await page.evaluate((u) => fetch(u, { method: 'HEAD' }).then((x) => x.ok), `/vendor/tesseract/${f}`), `OCR core ${f} self-hosted`);
  }
  await ctx.close();
}

{
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await enforceProductionCsp(page);
  await page.goto(`${BASE}/offline.html`);
  await page.waitForTimeout(300);
  check(await page.locator('#retry').isVisible(), 'offline page renders');
  check(errors.length === 0, `offline page: no CSP violations (${errors.join('; ')})`);
  await ctx.close();
}

{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const calls = [];
  const publicUrl = `${SB}/storage/v1/object/public/scanned-documents/${U}/1733-chek.jpg`;
  const imgRequests = [];
  page.on('request', (r) => r.resourceType() === 'image' && r.url().includes('/storage/') && imgRequests.push(r.url()));
  await installSupabaseMock(page, {
    calls,
    stateful: true,
    tables: {
      expense_documents: [
        { id: 'e1', user_id: U, vendor_name: 'OBI', document_date: '2026-12-01', total_amount: 10, currency: 'EUR', original_file_url: publicUrl, created_at: '2026-12-01T10:00:00Z' },
      ],
    },
  });
  await page.goto(`${BASE}/receipts`, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => [...document.images].some((i) => i.src.includes('/object/sign/')), null, { timeout: 8000 }).catch(() => {});
  check(calls.some((c) => c.startsWith('POST /storage/v1/object/sign')), 'receipt photo URL is signed before display');
  check(imgRequests.some((u) => u.includes(`/object/sign/scanned-documents/${U}/1733-chek.jpg`)), 'thumbnail loads the signed URL');
  check(!imgRequests.some((u) => u.includes('/object/public/scanned-documents/')), 'public URL never requested');
  check(errors.length === 0, `no page errors (${errors.join('; ')})`);
  await ctx.close();
}
{
  // Sites stage 8: privacy policy names every processor and says how to export / delete data
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await installSupabaseMock(page, { loggedIn: false });
  await page.goto(`${BASE}/privacy`, { waitUntil: 'networkidle' });
  const proc = (await page.getByTestId('processors').innerText().catch(() => '')).replace(/\s+/g, ' ');
  check(['Supabase', 'OpenAI', 'Stripe', 'ChatGPT Sites'].every((x) => proc.includes(x)), 'privacy policy lists Supabase, OpenAI, Stripe, ChatGPT Sites');
  check(proc.includes('не має доступу до ваших об’єктів'), 'privacy policy: admin has no access to client documents');
  const how = await page.getByTestId('rights-how').innerText().catch(() => '');
  check(how.includes('«Архів, кошик і резервна копія»') && how.includes('«Безпека та вхід»'), 'privacy policy points to the real export and deletion screens');
  check(errors.length === 0, `no page errors (${errors.join('; ')})`);
  await ctx.close();
}

await browser.close();
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
