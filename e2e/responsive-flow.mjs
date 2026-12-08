// Stage 18: mobile / tablet / desktop layout and load performance (mocked Supabase).
// Phone 360 px (small Android), iPhone 390 px, tablet 768 px, desktop 1280 px.
import { chromium } from 'playwright';
import { installSupabaseMock } from './mockSupabase.mjs';

const BASE = process.argv[2] || 'http://localhost:4173';
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
let passed = 0;
let failed = 0;
const check = (c, m) => (c ? (passed++, console.log(`OK: ${m}`)) : (failed++, console.error(`FAIL: ${m}`)));
const PAGES = ['/', '/projects', '/calculator', '/finance', '/profile', '/paywall', '/calendar', '/profile/archive', '/language', '/receipts', '/invoices'];
const SIZES = [
  { name: 'phone 360', width: 360, height: 740, mobile: true },
  { name: 'iPhone 390', width: 390, height: 844, mobile: true },
  { name: 'tablet 768', width: 768, height: 1024, mobile: false },
  { name: 'desktop 1280', width: 1280, height: 800, mobile: false },
];

for (const size of SIZES) {
  const ctx = await browser.newContext({ viewport: { width: size.width, height: size.height }, isMobile: size.mobile, hasTouch: size.mobile });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await installSupabaseMock(page, { stateful: true });
  const overflow = [];
  for (const path of PAGES) {
    await page.goto(`${BASE}${path}`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(150);
    const w = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, vw: window.innerWidth }));
    if (w.doc > w.vw + 1) overflow.push(`${path} (${w.doc}>${w.vw})`);
  }
  check(overflow.length === 0, `${size.name}: no horizontal scrolling on ${PAGES.length} screens ${overflow.join(' ')}`);
  if (size.mobile) {
    await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
    const nav = page.locator('nav').filter({ has: page.locator('a[href="/finance"], button') }).last();
    const boxes = await page.$$eval('nav a[href], nav button', (els) =>
      els.filter((e) => e.getBoundingClientRect().width > 0).map((e) => { const r = e.getBoundingClientRect(); return { w: r.width, h: r.height, bottom: r.bottom }; }),
    );
    const bottomItems = boxes.filter((b) => b.bottom > size.height - 120);
    check(bottomItems.length >= 5, `${size.name}: bottom navigation with 5 sections within thumb reach (${bottomItems.length})`);
    check(bottomItems.every((b) => b.h >= 44 && b.w >= 44), `${size.name}: navigation tap targets ≥ 44 px`);
    void nav;
  }
  check(errors.length === 0, `${size.name}: no page errors (${errors.join('; ')})`);
  await ctx.close();
}

// load performance on a throttled mid-range phone (4× slower CPU)
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await installSupabaseMock(page, { stateful: true });
  const t0 = Date.now();
  await page.goto(`${BASE}/`, { waitUntil: 'load' });
  await page.locator('nav:visible').first().waitFor({ timeout: 15000 });
  const shellMs = Date.now() - t0;
  const fcp = await page.evaluate(() => performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? -1);
  const jsKb = await page.evaluate(() =>
    Math.round(performance.getEntriesByType('resource').filter((r) => r.name.includes('/assets/js/')).reduce((s, r) => s + (r.transferSize || r.encodedBodySize || 0), 0) / 1024),
  );
  console.log(`  metrics: first contentful paint ${Math.round(fcp)} ms, navigation ready ${shellMs} ms, JS ${jsKb} KB (4× CPU throttle, local server)`);
  check(fcp > 0 && fcp < 2500, `first contentful paint < 2.5 s on throttled phone (${Math.round(fcp)} ms)`);
  check(shellMs < 5000, `app navigation usable < 5 s on throttled phone (${shellMs} ms)`);
  await page.goto(`${BASE}/finance`, { waitUntil: 'load' });
  const loadedPdf = await page.evaluate(() => performance.getEntriesByType('resource').some((r) => /pdf-vendor|tesseract/.test(r.name)));
  check(!loadedPdf, 'PDF/OCR libraries are not downloaded until a document is actually created');
  await ctx.close();
}

await browser.close();
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
