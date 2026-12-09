// ChatGPT Sites Worker (sites/handler.mjs): same headers and routing as vercel.json.
import { readFileSync } from 'node:fs';
// @ts-expect-error plain ESM helper without types
import { createHandler } from '../sites/handler.mjs';
// @ts-expect-error plain ESM helper without types
import { sitesConfig } from './build-sites.mjs';
// @ts-expect-error plain ESM helper without types
import { SECURITY_HEADERS } from './csp.mjs';

let failed = 0;
let passed = 0;
const ok = (c: boolean, m: string) => (c ? passed++ : (failed++, console.error(`FAIL: ${m}`)));

const HTML = '<!doctype html><title>MAISTRO</title>';
const config = sitesConfig(HTML);
const h = createHandler(config);
const files: Record<string, { body: string; type: string }> = {
  '/assets/js/index-abc.js': { body: 'console.log(1)', type: 'text/javascript' },
  '/vendor/tesseract/worker.min.js': { body: 'self.ocr=1', type: 'text/javascript' },
  '/manifest.json': { body: '{}', type: 'application/json' },
  '/sw.js': { body: '', type: 'text/javascript' },
  '/offline.html': { body: '<p>offline</p>', type: 'text/html' },
};
const ASSETS = {
  fetch: async (req: Request) => {
    const f = files[new URL(req.url).pathname];
    return f ? new Response(f.body, { headers: { 'Content-Type': f.type } }) : new Response('nf', { status: 404 });
  },
};
const get = (path: string, env: unknown = { ASSETS }, init?: RequestInit) => h.fetch(new Request(`https://maistro.pro${path}`, init), env);
const sec = SECURITY_HEADERS() as Array<{ key: string; value: string }>;
const hasSecurity = (r: Response) => sec.every((x) => r.headers.get(x.key) === x.value);

// app routes → index.html (deep links from Supabase emails must open the app)
for (const p of ['/', '/index.html', '/reset-password', '/login', '/projects/123', '/finance/reports/2026']) {
  const r = await get(p);
  ok(r.status === 200 && (await r.text()) === HTML && (r.headers.get('content-type') || '').startsWith('text/html'), `${p} → index.html`);
}
{
  const r = await get('/login?confirmed=1');
  ok(r.status === 200 && (await r.text()) === HTML, 'query string kept on app route');
  ok(hasSecurity(r), 'security headers (CSP, X-Frame-Options, …) on the document');
  ok(r.headers.get('cache-control') === 'public, max-age=0, must-revalidate', 'HTML is revalidated on every visit');
  ok((r.headers.get('content-security-policy') || '').includes("frame-ancestors 'none'"), 'CSP blocks framing (not possible with <meta>)');
}
// files
{
  const r = await get('/assets/js/index-abc.js');
  ok(r.status === 200 && (await r.text()) === 'console.log(1)', 'asset served from ASSETS');
  ok(r.headers.get('cache-control') === 'public, max-age=31536000, immutable', 'hashed assets cached for a year');
  ok(hasSecurity(r), 'security headers on assets too');
  const m = await get('/manifest.json');
  ok(m.headers.get('content-type') === 'application/manifest+json; charset=utf-8', 'manifest content type');
  const sw = await get('/sw.js');
  ok(sw.headers.get('service-worker-allowed') === '/' && sw.headers.get('cache-control') === 'public, max-age=0, must-revalidate', 'sw.js not cached');
  const off = await get('/offline.html');
  ok((await off.text()) === '<p>offline</p>', 'offline.html is a file, not the app');
}
{
  const r = await get('/assets/js/missing.js');
  ok(r.status === 404 && !(await r.text()).includes('<title>'), 'missing script → 404, never index.html');
  const noAssets = await get('/assets/js/index-abc.js', {});
  const ocr = await get('/vendor/tesseract/worker.min.js');
  ok(ocr.status === 200 && (await ocr.text()) === 'self.ocr=1', 'OCR worker file served from ASSETS although it matches the SPA rewrite');
  const missingJs = await get('/vendor/tesseract/missing.wasm.js');
  ok(missingJs.status === 200 && (await missingJs.text()) === HTML, 'missing file under the rewrite falls back to index.html (same as Vercel)');
  ok(noAssets.status === 404, 'without ASSETS binding files are not faked');
  const route = await get('/reset-password', {});
  ok(route.status === 200 && (await route.text()) === HTML, 'without ASSETS binding app routes still work (static-first platforms)');
}
// www → apex, methods
{
  const w = await h.fetch(new Request('https://www.maistro.pro/projects/1?a=b'), { ASSETS });
  ok(w.status === 301 && w.headers.get('location') === 'https://maistro.pro/projects/1?a=b', 'www → apex 301 keeps path and query');
  const p = await get('/', { ASSETS }, { method: 'POST', body: 'x' });
  ok(p.status === 405, 'POST rejected');
  const head = await get('/reset-password', { ASSETS }, { method: 'HEAD' });
  ok(head.status === 200 && (await head.text()) === '', 'HEAD has no body');
}
// config comes from the same rules as vercel.json (single source until Vercel is removed)
{
  const vercel = JSON.parse(readFileSync('vercel.json', 'utf8'));
  ok(config.pathHeaders.length === vercel.headers.length - 1, 'all per-path rules carried over');
  const hosting = JSON.parse(readFileSync('.openai/hosting.json', 'utf8'));
  ok(!('static' in hosting) && hosting.d1 === null && hosting.r2 === null, 'hosting.json: Worker build, no Sites storage (data stays in Supabase)');
  ok(!/secret|key|token/i.test(JSON.stringify(hosting)), 'no secrets in hosting.json');
}

console.log(`verify-sites: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
