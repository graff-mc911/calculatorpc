// Stage 18: the pure engines stay fast with a busy user's data (several years of records).
import { buildLedger, monthlySeries, periodOf, summarize } from '../src/core/finance/ledger.ts';
import { findDuplicates } from '../src/core/receipts/dedupe.ts';
import { toCsv } from '../src/core/export/csv.ts';
import { buildXlsx } from '../src/core/export/xlsx.ts';

let failed = 0;
let passed = 0;
const ok = (c: boolean, m: string) => (c ? passed++ : (failed++, console.error(`FAIL: ${m}`)));
const time = (f: () => unknown) => { const t = performance.now(); f(); return Math.round((performance.now() - t) * 10) / 10; };
const day = (i: number) => `20${23 + (i % 4)}-${String((i % 12) + 1).padStart(2, '0')}-${String((i % 28) + 1).padStart(2, '0')}`;

const N = 5000;
const make = (N: number) => ({
  invoices: Array.from({ length: N }, (_, i) => ({ id: `i${i}`, status: 'paid', date: day(i), total_gross: 100 + (i % 50), total_net: 90, document_number: `R-${i}` })),
  receipts: Array.from({ length: N }, (_, i) => ({ id: `r${i}`, receipt_date: day(i), amount_gross: 10 + (i % 90), issuer_name: `Shop ${i % 40}`, category: 'materials' })),
  expenseDocuments: Array.from({ length: N }, (_, i) => ({ id: `d${i}`, document_date: day(i + 3), total_amount: 20 + (i % 70), vendor_name: `Vendor ${i % 30}`, expense_category: 'tools' })),
  projectExpenses: Array.from({ length: N }, (_, i) => ({ id: `p${i}`, expense_date: day(i + 5), amount: 5 + (i % 30), title: 'X', category: 'transport' })),
});
const src = make(N);
const best = (f: () => unknown) => Math.min(...Array.from({ length: 5 }, () => time(f)));
let ledger: ReturnType<typeof buildLedger> = { entries: [], notes: [] };
const tLedger = best(() => { ledger = buildLedger(src); });
// Growth check is hardware-independent: 4× more records must cost < 10× the time (linear ≈ 4–6×, quadratic ≈ 16×).
const small = make(N / 4);
const tSmall = Math.max(0.1, best(() => buildLedger(small)));
const tSum = time(() => { for (let y = 2023; y <= 2026; y++) { summarize(ledger.entries, periodOf('year', y)); monthlySeries(ledger.entries, y); } });
console.log(`  ledger from ${4 * N} records: ${tLedger} ms (${4 * N / 4}: ${tSmall} ms); 4 yearly summaries + charts: ${tSum} ms`);
ok(ledger.entries.length > 3 * N, 'ledger built from 20 000 records');
ok(tLedger / tSmall < 10, `ledger grows ~linearly: 4× records → ${(tLedger / tSmall).toFixed(1)}× time (< 10×; quadratic ≈ 16×)`);
// Absolute ceiling for slow CI runners (the old quadratic version took 0.8 s locally, 1.6 s on GitHub).
ok(tLedger < 1000, `ledger of 20 000 records < 1 s (${tLedger} ms)`);
ok(tSum < 300, `yearly summaries + charts < 0.3 s (${tSum} ms)`);

const pool = Array.from({ length: 2000 }, (_, i) => ({ id: `x${i}`, merchant: `Shop ${i % 40}`, date: day(i), total: 10 + (i % 90), receiptNumber: '' }));
const tDup = time(() => findDuplicates({ merchant: 'Shop 7', date: day(7), total: 17, receiptNumber: '' }, pool as never));
ok(tDup < 100, `duplicate check against 2 000 receipts < 0.1 s (${tDup} ms)`);

const rows = Array.from({ length: 20000 }, (_, i) => ({ date: day(i), label: `Item ${i}`, amount: i / 7 }));
const tCsv = time(() => toCsv(rows, [{ key: 'date', header: 'Date' }, { key: 'label', header: 'Label' }, { key: 'amount', header: 'Amount' }]));
const tX = time(() => buildXlsx([{ name: 'Rows', rows: rows.map((r) => [r.date, r.label, r.amount]) }]));
console.log(`  export 20 000 rows: CSV ${tCsv} ms, Excel ${tX} ms`);
ok(tCsv < 500 && tX < 1500, `export of 20 000 rows: CSV < 0.5 s, Excel < 1.5 s`);

console.log(`verify-performance: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
