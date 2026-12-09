// The ChatGPT Sites build (dist/client + dist/server/index.js) in a real browser, behind a local
// emulator of the two ways the platform may route requests (not documented yet, see MIGRATION_PLAN):
//   "assets"       every request hits the Worker, files come from env.ASSETS
//   "static-first" the platform serves dist/client itself and calls the Worker only for misses
// Headers come from the Worker (mock CSP off), so a CSP violation here is a real one.
// Usage: npm run build:sites && node e2e/sites-flow.mjs
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { installSupabaseMock } from './mockSupabase.mjs';

const ROOT = 'dist/client';
const worker = (await import(pathToFileURL('dist/server/index.js').href)).default;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.gz': 'application/gzip', '.txt': 'text/plain', '.xml': 'application/xml', '.webmanifest': 'application/manifest+json', '.jpg': 'image/jpeg' };

async function fileResponse(pathname) {
  const p = normalize(join(ROOT, decodeURIComponent(pathname)));
  if (!p.startsWith(ROOT)) return null;
  try {
    if (!(await stat(p)).isFile()) return null;
    return new Response(await readFile(p), { headers: { 'Content-Type': TYPES[extname(p)] || 'application/octet-stream' } });
  } catch {
    return null;
  }
}
const ASSETS = { fetch: async (req) => (await fileResponse(new URL(req.url).pathname)) ?? new Response('Not Found', { status: 404 }) };

function serve(mode, port) {
  return new Promise((resolve) => {
    const server = createServer(async (req, res) => {
      const request = new Request(`http://localhost:${port}${req.url}`, { method: req.method, headers: { host: `localhost:${port}` } });
      let response;
      if (mode === 'static-first' && new URL(request.url).pathname !== '/') response = await fileResponse(new URL(request.url).pathname);
      if (!response) response = await worker.fetch(request, mode === 'assets' ? { ASSETS } : {}, {});
      res.writeHead(response.status, Object.fromEntries(response.headers));
      res.end(Buffer.from(await response.arrayBuffer()));
    });
    server.listen(port, () => resolve(server));
  });
}

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
let failed = 0;
let passed = 0;
const check = (cond, msg) => (cond ? (passed++, console.log(`OK: ${msg}`)) : (failed++, console.error(`FAIL: ${msg}`)));

for (const [mode, port] of [['assets', 4181], ['static-first', 4182]]) {
  const server = await serve(mode, port);
  const base = `http://localhost:${port}`;
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  const errors = [];
  const cspViolations = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (/Content Security Policy|Refused to/i.test(m.text())) cspViolations.push(m.text()); });
  await installSupabaseMock(page, { loggedIn: false, csp: false });

  // deep link from a Supabase email
  const resp = await page.goto(`${base}/reset-password`, { waitUntil: 'networkidle' });
  check(resp.status() === 200, `[${mode}] /reset-password opens (200)`);
  check((resp.headers()['content-security-policy'] || '').includes("frame-ancestors 'none'"), `[${mode}] CSP header from the Worker`);
  check(resp.headers()['x-frame-options'] === 'DENY', `[${mode}] X-Frame-Options from the Worker`);
  // no recovery token in this test → the app's own "link invalid" screen proves the route reached React
  check(await page.getByText('Посилання недійсне').isVisible(), `[${mode}] reset-password page rendered by the app`);

  await page.goto(`${base}/login?confirmed=1`, { waitUntil: 'networkidle' });
  check(await page.getByRole('button', { name: 'Увійти' }).isVisible(), `[${mode}] /login?confirmed=1 renders the login form`);

  await page.goto(`${base}/finance`, { waitUntil: 'networkidle' });
  check(new URL(page.url()).pathname === '/login', `[${mode}] protected route still redirects to /login`);

  const manifest = await page.request.get(`${base}/manifest.json`);
  check(manifest.ok() && (await manifest.json()).short_name === 'MAISTRO', `[${mode}] manifest.json is the real file`);
  const missing = await page.request.get(`${base}/assets/js/does-not-exist.js`);
  check(missing.status() === 404, `[${mode}] missing script → 404, not index.html`);
  for (const f of ['/vendor/tesseract/worker.min.js', '/vendor/tesseract/tesseract-core-simd-lstm.wasm.js']) {
    const r = await page.request.get(`${base}${f}`);
    const body = await r.text();
    check(r.ok() && !body.trimStart().startsWith('<') && /javascript/.test(r.headers()['content-type'] || ''), `[${mode}] OCR file ${f} served as JavaScript, not index.html`);
  }

  check(errors.length === 0, `[${mode}] no page errors (${errors.join('; ')})`);
  check(cspViolations.length === 0, `[${mode}] no CSP violations under the Worker's real header (${cspViolations.slice(0, 2).join('; ')})`);
  await ctx.close();
  server.close();
}

await browser.close();
console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
