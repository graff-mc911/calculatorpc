// PWA checks: manifest, icons (real PNG sizes), iOS meta, rewrites that must not swallow PWA files,
// and the deliberate "no caching service worker" policy (old SWs broke iOS home-screen icons).
import { existsSync, readFileSync } from 'node:fs';

let failed = 0;
let passed = 0;
const ok = (c: boolean, m: string) => (c ? passed++ : (failed++, console.error(`FAIL: ${m}`)));

const pngSize = (file: string): [number, number] | null => {
  const b = readFileSync(file);
  if (b.length < 24 || b.toString('ascii', 1, 4) !== 'PNG') return null;
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
};

const m = JSON.parse(readFileSync('public/manifest.json', 'utf8'));
ok(Boolean(m.name) && Boolean(m.short_name) && m.short_name.length <= 12, 'manifest name + short_name (≤12 chars)');
ok(m.start_url === '/' && m.scope === '/' && m.id === '/', 'start_url/scope/id are /');
ok(['standalone', 'fullscreen'].includes(m.display), 'display standalone');
ok(/^#[0-9a-f]{6}$/i.test(m.theme_color) && /^#[0-9a-f]{6}$/i.test(m.background_color), 'theme/background colours');

for (const icon of m.icons) {
  const f = `public${icon.src}`;
  const exists = existsSync(f);
  ok(exists, `icon exists: ${icon.src}`);
  if (!exists) continue;
  const size = pngSize(f);
  const [w, h] = icon.sizes.split('x').map(Number);
  ok(size !== null && size[0] === w && size[1] === h, `icon ${icon.src} is a ${icon.sizes} PNG (got ${size})`);
}
const has = (s: string, p: string) => m.icons.some((i: { sizes: string; purpose?: string }) => i.sizes === s && (i.purpose ?? 'any').includes(p));
ok(has('192x192', 'any') && has('512x512', 'any'), 'installable icons 192 + 512');
ok(has('512x512', 'maskable'), 'maskable icon for Android');

const app = readFileSync('src/App.tsx', 'utf8');
for (const s of m.shortcuts ?? []) {
  ok(app.includes(`path="${s.url}"`), `shortcut route exists: ${s.url}`);
  for (const i of s.icons ?? []) ok(existsSync(`public${i.src}`), `shortcut icon exists: ${i.src}`);
}

const html = readFileSync('index.html', 'utf8');
ok(html.includes('rel="manifest" href="/manifest.json"'), 'index.html links manifest');
ok(/name="viewport"[^>]*viewport-fit=cover/.test(html), 'viewport-fit=cover for notched iPhones');
ok(html.includes(`name="theme-color" content="${m.theme_color}"`), 'theme-color meta matches manifest');
ok(html.includes('apple-mobile-web-app-capable') && html.includes('apple-mobile-web-app-title'), 'iOS home-screen meta');
const apple = pngSize('public/apple-touch-icon.png');
ok(apple !== null && apple[0] === 180 && apple[1] === 180, 'apple-touch-icon.png is 180×180');

// SPA rewrite must not swallow PWA files (otherwise manifest/icons return index.html)
const vercel = JSON.parse(readFileSync('vercel.json', 'utf8'));
const spa = (vercel.rewrites ?? []).find((r: { destination: string }) => r.destination === '/index.html');
ok(Boolean(spa), 'SPA rewrite present');
if (spa) {
  const re = new RegExp(`^${spa.source.replace(/^\//, '\\/').replace(/:\w+\*/g, '.*')}$`);
  for (const p of ['/manifest.json', '/sw.js', '/service-worker.js', '/offline.html', '/icons/maistro/icon-192.png', '/apple-touch-icon.png']) {
    ok(!re.test(p), `rewrite leaves ${p} alone`);
  }
  ok(re.test('/projects/abc') && re.test('/finance'), 'rewrite still serves app routes');
}

// Service-worker policy: the shipped workers are inert (no fetch handler) and the app clears old ones.
for (const f of ['public/sw.js', 'public/service-worker.js']) {
  const src = readFileSync(f, 'utf8');
  ok(!/addEventListener\(\s*['"]fetch['"]/.test(src), `${f} has no fetch handler (cannot serve stale code)`);
}
const reg = readFileSync('src/registerServiceWorker.ts', 'utf8');
ok(!reg.includes('serviceWorker.register('), 'app does not register a caching service worker');
ok(html.includes('name="cpc-build"'), 'build id meta present (forces refresh of old installs)');

// One canonical origin everywhere (maistro.pro, see SITES_DEPLOY.md)
{
  const meta = readFileSync('src/components/DocumentMeta.tsx', 'utf8');
  const origin = /export const SITE = '([^']+)'/.exec(meta)?.[1] ?? '';
  ok(origin === 'https://maistro.pro', `canonical origin is https://maistro.pro (${origin})`);
  for (const f of ['index.html', 'public/sitemap.xml', 'public/robots.txt']) {
    const src = readFileSync(f, 'utf8');
    const urls = [...src.matchAll(/https:\/\/[a-z0-9.-]+\.(?:com|pro|app)\//g)].map((m) => m[0]);
    ok(urls.length > 0 && urls.every((u) => u === `${origin}/`), `${f} uses only ${origin} (${[...new Set(urls)].join(', ')})`);
  }
}

console.log(`verify-pwa: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
