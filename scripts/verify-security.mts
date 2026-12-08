import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { isPrivateBucket, ownerFolderOf, parseStorageUrl } from '../src/core/storage/storageUrl.ts';
// @ts-expect-error plain ESM helper without types
import { buildCsp, vercelWithHeaders } from './csp.mjs';

let failed = 0;
let passed = 0;
const ok = (c: boolean, m: string) => (c ? passed++ : (failed++, console.error(`FAIL: ${m}`)));
const SB = 'https://dnqudrucyypmfuskyfjw.supabase.co';
const U = '11111111-1111-4111-8111-111111111111';

// --- storage URLs → signed URLs
const pub = parseStorageUrl(`${SB}/storage/v1/object/public/scanned-documents/${U}/1733%20chek.jpg`, SB);
ok(pub?.bucket === 'scanned-documents' && pub?.path === `${U}/1733 chek.jpg`, 'public URL parsed, path decoded');
ok(parseStorageUrl(`${SB}/storage/v1/object/sign/invoice-pdfs/${U}/a.pdf?token=x`, SB)?.path === `${U}/a.pdf`, 'signed URL parsed, query dropped');
ok(parseStorageUrl(`https://evil.example/storage/v1/object/public/scanned-documents/${U}/a.jpg`, SB) === null, 'foreign host ignored');
for (const raw of [`${U}/../x.jpg`, `${U}/%2e%2e/x.jpg`, `${U}/..%2fx.jpg`, `${U}//x.jpg`]) {
  const r = parseStorageUrl(`${SB}/storage/v1/object/public/scanned-documents/${raw}`, SB);
  ok(r === null || (!r.path.split('/').includes('..') && !r.path.includes('//')), `no '..' or empty segment survives: ${raw}`);
}
ok(parseStorageUrl('data:image/png;base64,AAAA', SB) === null && parseStorageUrl('blob:http://x/1', SB) === null, 'data/blob URLs untouched');
ok(parseStorageUrl('', SB) === null && parseStorageUrl(null, SB) === null && parseStorageUrl('not a url', SB) === null, 'garbage → null');
ok(isPrivateBucket('scanned-documents') && isPrivateBucket('uploaded-invoices') && isPrivateBucket('invoice-pdfs'), 'receipt/invoice buckets treated as private');
ok(!isPrivateBucket('company-logos'), 'logos stay public (needed in PDFs)');
ok(ownerFolderOf(`${U}/x.jpg`) === U && ownerFolderOf('public/x.jpg') === null, 'owner folder rule');

// --- security headers: vercel.json must equal the generated policy (no hand edits drifting)
const vercel = JSON.parse(readFileSync('vercel.json', 'utf8'));
ok(JSON.stringify(vercelWithHeaders(vercel)) === JSON.stringify(vercel), 'vercel.json headers up to date (run: node scripts/csp.mjs --write)');
const csp: string = buildCsp();
const scriptSrc = csp.split('; ').find((d) => d.startsWith('script-src')) || '';
ok(!scriptSrc.includes("'unsafe-inline'") && !scriptSrc.includes("'unsafe-eval'"), 'no unsafe-inline/unsafe-eval for scripts');
ok(!/cdn\.jsdelivr|unpkg/.test(scriptSrc), 'no third-party script origins (OCR self-hosted)');
ok(csp.includes("frame-ancestors 'none'") && csp.includes("object-src 'none'"), 'clickjacking + plugins blocked');
const html = readFileSync('index.html', 'utf8') + readFileSync('public/offline.html', 'utf8');
ok(!/\son[a-z]+\s*=\s*["']/i.test(html.replace(/<script[\s\S]*?<\/script>/g, '')), 'no inline event handlers in served HTML');

// --- secrets never in client code
const walk = (d: string): string[] =>
  readdirSync(d).flatMap((f) => {
    const p = join(d, f);
    return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx|js|mjs)$/.test(f) ? [p] : [];
  });
const clientFiles = walk('src');
const leaks = clientFiles.filter((f) => {
  const s = readFileSync(f, 'utf8');
  // real key material, or reading a server-only variable from the client bundle
  return /sk_(live|test)_[A-Za-z0-9]{8,}|sk-[A-Za-z0-9_-]{20,}|whsec_[A-Za-z0-9]{8,}|eyJ[A-Za-z0-9_-]{20,}\.eyJ[A-Za-z0-9_-]{20,}\.|import\.meta\.env\.\w*(SECRET|SERVICE_ROLE|OPENAI|STRIPE_SECRET)/.test(s);
});
ok(leaks.length === 0, `no server secrets referenced in client code (${leaks.join(', ')})`);
const envExample = readFileSync('.env.example', 'utf8');
ok(!/^VITE_[A-Z_]*(SECRET|SERVICE|OPENAI|STRIPE_SECRET)/m.test(envExample), '.env.example exposes no secret as VITE_*');

// --- edge functions: every browser-callable function verifies the user and uses the shared CORS allow-list
const fnDir = 'supabase/functions';
const fns = readdirSync(fnDir).filter((f) => !f.startsWith('_') && statSync(join(fnDir, f)).isDirectory());
for (const f of fns) {
  const src = readFileSync(join(fnDir, f, 'index.ts'), 'utf8');
  if (f === 'stripe-webhook') {
    ok(/constructEvent(Async)?\(/.test(src), 'stripe-webhook verifies the Stripe signature');
    continue;
  }
  ok(/auth\.getUser\(/.test(src), `${f}: verifies the caller's JWT`);
  ok(src.includes('_shared/cors.ts') && !/Access-Control-Allow-Origin":\s*"\*"/.test(src), `${f}: CORS limited to allowed origins`);
}

// --- account deletion removes files from every private bucket the app writes to
const del = readFileSync('supabase/functions/delete-account/index.ts', 'utf8');
for (const b of ['scanned-documents', 'uploaded-invoices', 'invoice-pdfs', 'project-files', 'company-logos']) {
  ok(del.includes(`"${b}"`), `delete-account wipes bucket ${b}`);
}

console.log(`verify-security: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
