// Single source of truth for the Content-Security-Policy: hashes every inline <script> of the HTML
// files we serve, and either prints the policy or (with --write) updates vercel.json.
// `npm test` (scripts/verify-security.ts) fails if vercel.json is out of date.
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

export const SUPABASE_HOST = 'dnqudrucyypmfuskyfjw.supabase.co';
export const HTML_FILES = ['index.html', 'public/offline.html'];

export function inlineScriptHashes(root = '.') {
  const out = [];
  for (const f of HTML_FILES) {
    const html = readFileSync(`${root}/${f}`, 'utf8');
    for (const m of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) {
      out.push(`'sha256-${createHash('sha256').update(m[1]).digest('base64')}'`);
    }
  }
  return out;
}

export function buildCsp(root = '.') {
  const sb = `https://${SUPABASE_HOST}`;
  return [
    "default-src 'self'",
    `script-src 'self' 'wasm-unsafe-eval' ${inlineScriptHashes(root).join(' ')}`,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    `img-src 'self' data: blob: ${sb}`,
    // jsdelivr: OCR language data only (code is self-hosted in /vendor/tesseract)
    `connect-src 'self' ${sb} wss://${SUPABASE_HOST} https://cdn.jsdelivr.net`,
    `frame-src 'self' blob: data: ${sb}`,
    "worker-src 'self' blob:",
    "media-src 'self' blob: data:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    'upgrade-insecure-requests',
  ].join('; ');
}

export const SECURITY_HEADERS = (root = '.') => [
  { key: 'Content-Security-Policy', value: buildCsp(root) },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=(), payment=(), usb=()' },
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin-allow-popups' },
];

export function vercelWithHeaders(vercel, root = '.') {
  const rest = vercel.headers.filter((h) => h.source !== '/(.*)');
  return { ...vercel, headers: [{ source: '/(.*)', headers: SECURITY_HEADERS(root) }, ...rest] };
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  const vercel = JSON.parse(readFileSync('vercel.json', 'utf8'));
  const next = vercelWithHeaders(vercel);
  if (process.argv.includes('--write')) {
    writeFileSync('vercel.json', JSON.stringify(next, null, 2) + '\n');
    console.log('vercel.json security headers updated');
  } else console.log(buildCsp());
}
