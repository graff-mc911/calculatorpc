// Build for ChatGPT Sites (see MIGRATION_PLAN.md):
//   dist/client/            Vite build (static files)
//   dist/server/index.js    Worker: security headers, cache rules, SPA routes (sites/handler.mjs)
//   dist/.openai/hosting.json
// Usage: node scripts/build-sites.mjs   (runs `vite build --outDir dist/client` first)
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { build } from 'esbuild';
import { SECURITY_HEADERS } from './csp.mjs';

export function sitesConfig(indexHtml, root = '.') {
  const vercel = JSON.parse(readFileSync(`${root}/vercel.json`, 'utf8'));
  return {
    indexHtml,
    securityHeaders: SECURITY_HEADERS(root),
    // per-path rules (everything except the global "/(.*)" security block)
    pathHeaders: vercel.headers.filter((h) => h.source !== '/(.*)'),
    spaRoute: vercel.rewrites.find((r) => r.destination === '/index.html').source,
  };
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  if (!process.argv.includes('--skip-vite')) {
    rmSync('dist', { recursive: true, force: true });
    execFileSync('node', ['scripts/copy-ocr-assets.mjs'], { stdio: 'inherit' });
    execFileSync('npx', ['vite', 'build', '--outDir', 'dist/client', '--emptyOutDir'], { stdio: 'inherit' });
  }
  if (!existsSync('dist/client/index.html')) throw new Error('dist/client/index.html missing');
  const config = sitesConfig(readFileSync('dist/client/index.html', 'utf8'));
  await build({
    entryPoints: ['sites/entry.mjs'],
    bundle: true,
    format: 'esm',
    platform: 'neutral',
    target: 'es2022',
    outfile: 'dist/server/index.js',
    define: { __SITES_CONFIG__: JSON.stringify(config) },
    logLevel: 'warning',
  });
  const hosting = JSON.parse(readFileSync('.openai/hosting.json', 'utf8'));
  mkdirSync('dist/.openai', { recursive: true });
  writeFileSync('dist/.openai/hosting.json', JSON.stringify(hosting, null, 2) + '\n');
  console.log('Sites build ready: dist/client, dist/server/index.js, dist/.openai/hosting.json');
}
