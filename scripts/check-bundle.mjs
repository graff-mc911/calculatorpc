// Performance budget for the first page load (run after `vite build`).
// Fails if the JS the browser must download before showing anything grows past the budget,
// or if heavy libraries (PDF, OCR, spreadsheets) sneak back into the first load.
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

const BUDGET_KB = 300; // gzip, all JS referenced by index.html
const html = readFileSync('dist/index.html', 'utf8');
const files = [...html.matchAll(/(?:src|href)="\/(assets\/js\/[^"]+\.js)"/g)].map((m) => m[1]);
let total = 0;
const rows = files.map((f) => {
  const gz = gzipSync(readFileSync(`dist/${f}`)).length;
  total += gz;
  return `${(gz / 1024).toFixed(1).padStart(7)} KB  ${f}`;
});
console.log(rows.join('\n'));
console.log(`${(total / 1024).toFixed(1).padStart(7)} KB  total first-load JS (gzip), budget ${BUDGET_KB} KB`);
const heavy = files.filter((f) => /pdf-vendor|tesseract|xlsx|invoiceImport|priceCatalog/.test(f));
let fail = false;
if (total > BUDGET_KB * 1024) { console.error('FAIL: first-load JS over budget'); fail = true; }
if (heavy.length) { console.error(`FAIL: heavy chunks in first load: ${heavy.join(', ')}`); fail = true; }
if (!fail) console.log('bundle budget OK');
process.exit(fail ? 1 : 0);
