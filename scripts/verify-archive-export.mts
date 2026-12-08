import { unzipSync, strFromU8 } from 'fflate';
import { autoColumns, csvCell, safeFileName, toCsv } from '../src/core/export/csv.ts';
import { buildBackupZip, buildManifest, referencedStoredFiles } from '../src/core/export/backupZip.ts';
import { parseStorageUrl } from '../src/core/storage/storageUrl.ts';

let failed = 0;
let passed = 0;
const ok = (c: boolean, m: string) => (c ? passed++ : (failed++, console.error(`FAIL: ${m}`)));

// CSV cells
ok(csvCell('просто текст') === 'просто текст', 'plain cell');
ok(csvCell('a;b') === '"a;b"', 'separator quoted');
ok(csvCell('He said "hi"') === '"He said ""hi"""', 'quotes doubled');
ok(csvCell('line1\nline2') === '"line1\nline2"', 'newline quoted');
ok(csvCell('=HYPERLINK("http://x")') === `"'=HYPERLINK(""http://x"")"`, 'formula neutralised');
ok(csvCell('@SUM(A1)') === "'@SUM(A1)" && csvCell('+1+2') === "'+1+2", '@ and + neutralised');
ok(csvCell('-12.5') === '-12.5' && csvCell(-3) === '-3', 'negative numbers untouched');
ok(csvCell('-cmd') === "'-cmd", 'dash text neutralised');
ok(csvCell(null) === '' && csvCell(undefined) === '', 'null → empty');
ok(csvCell({ a: 1 }) === '"{""a"":1}"', 'object → quoted JSON');

const rows = [
  { id: 1, name: 'Квартира', total: 1234.5 },
  { id: 2, name: 'Ванна; кухня', extra: true },
];
const csv = toCsv(rows, autoColumns(rows));
ok(csv.startsWith('﻿id;name;total;extra\r\n'), 'BOM + header from union of keys');
ok(csv.includes('2;"Ванна; кухня";;true\r\n'), 'missing value → empty cell');

ok(safeFileName('../../etc/passwd') === '_.._etc_passwd', 'path traversal removed');
ok(safeFileName('Фото: кухня?.jpg') === 'Фото_ кухня_.jpg', 'unsafe chars replaced, Cyrillic kept');
ok(safeFileName('   ') === 'file', 'empty → fallback');

// ZIP
const input = {
  exportedAt: '2026-12-08T10:00:00.000Z',
  userEmail: 'master@example.com',
  tables: { projects: rows, clients: [], activity_log: [{ id: 1, action: 'created' }] },
  missing: [{ table: 'receipts', reason: 'not_created' }],
  files: [
    { path: 'Квартира/photo/kitchen.jpg', data: new Uint8Array([1, 2, 3]) },
    { path: 'Квартира/photo/kitchen.jpg', data: new Uint8Array([4]) },
    { path: '../evil/../../x.jpg', data: new Uint8Array([5]) },
  ],
  skippedFiles: [{ name: 'big.pdf', reason: 'size_limit_200mb' }],
};
const zip = unzipSync(buildBackupZip(input));
const names = Object.keys(zip);
ok(names.includes('README.txt') && names.includes('manifest.json'), 'readme + manifest');
ok(names.includes('data/projects.json') && names.includes('data/clients.json'), 'JSON per table (empty too)');
ok(names.includes('csv/projects.csv') && !names.includes('csv/clients.csv'), 'CSV only for non-empty export tables');
ok(!names.includes('csv/activity_log.csv'), 'no CSV for internal tables');
ok(JSON.parse(strFromU8(zip['data/projects.json']))[1].name === 'Ванна; кухня', 'JSON round-trip');
ok(names.includes('files/Квартира/photo/kitchen.jpg') && names.includes('files/Квартира/photo/kitchen (2).jpg'), 'duplicate names deduped');
ok(names.every((n) => !n.split('/').includes('..')), 'no ".." entries in ZIP');
ok(zip['files/Квартира/photo/kitchen.jpg'].length === 3, 'file bytes preserved');
const manifest = JSON.parse(strFromU8(zip['manifest.json']));
ok(manifest.tables.projects === 2 && manifest.files === 3, 'manifest counts');
ok(manifest.missing_tables[0].table === 'receipts' && manifest.skipped_files[0].name === 'big.pdf', 'manifest reports gaps');
ok(buildManifest(input).format === 'maistro-backup', 'manifest format tag');

// ---- full backup also collects originals referenced by URL (receipts, invoices, logos) ----
{
  const SB = 'https://ref.supabase.co';
  const U = '11111111-1111-4111-8111-111111111111';
  const O = '22222222-2222-4222-8222-222222222222';
  const refs = referencedStoredFiles({
    expense_documents: [{ id: 1, original_file_url: `${SB}/storage/v1/object/public/scanned-documents/${U}/chek%201.jpg` }],
    invoices: [
      { id: 2, uploaded_pdf_url: `${SB}/storage/v1/object/public/uploaded-invoices/${U}/inv.pdf`, pdf_url: `${SB}/storage/v1/object/sign/invoice-pdfs/${U}/out.pdf?token=x` },
      { id: 3, pdf_url: `${SB}/storage/v1/object/public/invoice-pdfs/${U}/out.pdf` },
    ],
    receipts: [{ id: 4, image_url: `${SB}/storage/v1/object/public/scanned-documents/${O}/foreign.jpg` }, { id: 5, image_url: 'https://evil.example/storage/v1/object/public/scanned-documents/x/y.jpg' }],
    project_files: [{ id: 6, url: `${SB}/storage/v1/object/public/project-files/${U}/p.jpg` }],
    company_profile: [{ logo_url: `${SB}/storage/v1/object/public/company-logos/${U}/logo.png` }],
  }, (u) => parseStorageUrl(u, SB), U);
  const keys = refs.map((r) => `${r.bucket}/${r.path}`).sort();
  ok(keys.length === 4, `receipt, uploaded invoice, generated invoice (deduped) and logo collected (${keys.join(', ')})`);
  ok(keys.includes(`scanned-documents/${U}/chek 1.jpg`), 'receipt original from expense_documents.original_file_url');
  ok(!keys.some((k) => k.includes(O)) && !keys.some((k) => k.includes('evil')), 'foreign owner folder and foreign host ignored');
  ok(!keys.some((k) => k.startsWith('project-files/')), 'project_files handled separately');
}

if (failed) { console.error(`\n${failed} failed, ${passed} passed`); process.exit(1); }
console.log(`\nAll archive/export checks passed (${passed})`);
