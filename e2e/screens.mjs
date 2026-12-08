// Usage: node e2e/screens.mjs <baseUrl> <outDir>
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { installSupabaseMock } from './mockSupabase.mjs';

const [base = 'http://localhost:4173', out = 'e2e-screens'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
const errors = [];
for (const theme of ['dark', 'light']) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${theme} pageerror: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && errors.push(`${theme} console: ${m.text()}`));
  await installSupabaseMock(page);
  await page.addInitScript((t) => localStorage.setItem('maistro-theme', t), theme);
  for (const [name, path] of [['home', '/'], ['finance', '/finance'], ['profile', '/profile'], ['projects', '/projects'], ['calculator', '/calculator']]) {
    await page.goto(base + path, { waitUntil: 'networkidle' });
    await page.waitForTimeout(400);
    const tab = await page.locator('nav[aria-label="Main"] [aria-current="page"]').textContent().catch(() => null);
    console.log(`${theme} ${path} active tab: ${tab}`);
    await page.screenshot({ path: `${out}/${theme}-${name}.png` });
  }
  await ctx.close();
}
await browser.close();
console.log(errors.length ? `ERRORS:\n${errors.join('\n')}` : 'no page errors');
