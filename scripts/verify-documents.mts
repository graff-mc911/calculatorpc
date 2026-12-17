import * as XLSX from 'xlsx';
import { buildXlsx, columnName, safeSheetName } from '../src/core/export/xlsx.ts';
import { asciiFileName, projectPdfFileName } from '../src/core/export/csv.ts';
import { actLines, actNumber } from '../src/core/projects/act.ts';
import { reportTables } from '../src/core/finance/report.ts';
import { buildLedger, periodOf, summarize } from '../src/core/finance/ledger.ts';

let failed = 0;
let passed = 0;
const ok = (c: boolean, m: string) => (c ? passed++ : (failed++, console.error(`FAIL: ${m}`)));

ok(columnName(0) === 'A' && columnName(25) === 'Z' && columnName(26) === 'AA' && columnName(701) === 'ZZ' && columnName(702) === 'AAA', 'column names');
const used = new Set<string>();
ok(safeSheetName('Роботи/витрати [2026]', used) === 'Роботи витрати  2026', 'forbidden sheet chars removed');
ok(safeSheetName('роботи витрати  2026', used) === 'роботи витрати  2026 2', 'duplicate sheet names made unique');
ok(safeSheetName('x'.repeat(40), used).length === 31, 'sheet name ≤ 31 chars');

// round-trip through an independent reader (SheetJS, read-only in tests)
const bytes = buildXlsx([
  { name: 'Роботи', rows: [['Назва', 'Сума'], ['Плитка <кухня> & "ванна"', 1234.56], ['=CMD()', -3], ['', null], ['Кінець', 0]], widths: [30, 12] },
  { name: 'Друга', rows: [['a'], ['b']] },
]);
const wb = XLSX.read(bytes, { type: 'array' });
ok(wb.SheetNames.join('|') === 'Роботи|Друга', 'sheets readable with names');
const ws = wb.Sheets['Роботи'];
ok(ws.A2.v === 'Плитка <кухня> & "ванна"' && ws.B2.v === 1234.56 && ws.B2.t === 'n', 'text escaped, numbers stay numbers');
ok(ws.A3.v === '=CMD()' && ws.A3.t === 's' && !ws.A3.f, 'formula-looking text stored as text, not formula');
ok(ws.B5.v === 0 && !ws.A4, 'zero kept, empty cells skipped');

ok(asciiFileName('Квартира, вул. Шевченка, 12') === 'kvartyra-vul.-shevchenka-12', 'Ukrainian name transliterated for downloads');
// regression 2026-12-17: Cyrillic object names produced "estimate-_.pdf"
ok(projectPdfFileName('Тестова кухня, синтетичний об’єкт') === 'estimate-testova-kukhnia-syntetychnyi-ob-iekt.pdf', `estimate PDF name transliterated (${projectPdfFileName('Тестова кухня, синтетичний об’єкт')})`);
ok(projectPdfFileName('Квартира', 'internal') === 'cost-kvartyra.pdf', 'internal cost report PDF name');
ok(projectPdfFileName('!!!') === 'estimate-object.pdf', 'fallback when nothing is left of the name');
ok(asciiFileName('Señor Café') === 'senor-cafe' && asciiFileName('***') === 'file', 'accents stripped, empty → fallback');

// act
const { lines, totalCents } = actLines([
  { title: 'Укладання плитки', quantity: '12,5', unit: 'm2', unit_price: '28.40' },
  { title: 'Грунтування', quantity: 12.5, unit: 'm2', unit_price: 0.1 },
  { title: '', quantity: 1, unit: 'pcs', unit_price: 10 },
  { title: 'Нуль', quantity: 0, unit: 'pcs', unit_price: 10 },
  { title: 'Без ціни', quantity: 1, unit: 'pcs', unit_price: 'abc' },
]);
ok(lines.length === 2 && lines[0].unit === 'м²', 'invalid lines skipped, units localised');
ok(lines[0].totalCents === 35500 && lines[1].totalCents === 125, 'line totals in cents (12,5 × 28,40 = 355,00; 12,5 × 0,10 = 1,25)');
ok(totalCents === 35625, 'act total');
ok(actNumber('1a2b3c4d-0000', '2026-12-08') === 'A-20261208-1a2b', 'act number');

// finance report rows
const { entries } = buildLedger({
  invoices: [{ id: 'i1', status: 'paid', date: '2026-03-10', total_gross: 121, total_net: 100, document_number: 'R-1' }],
  projectExpenses: [{ id: 'e1', title: 'Цемент', amount: 10.5, expense_date: '2026-03-11', category: 'materials' }],
});
const p = periodOf('month', 2026, 2);
const t = reportTables(entries, p, summarize(entries, p), (c) => (c === 'materials' ? 'Матеріали' : 'Інше'));
ok(t.rows.length === 2 && t.rows[0].kind === 'Дохід' && t.rows[1].amount === -10.5, 'report rows sorted, expenses negative');
ok(t.summary[2][1] === 110.5 && t.categories[0][0] === 'Матеріали', 'report summary and categories');

if (failed) { console.error(`\n${failed} failed, ${passed} passed`); process.exit(1); }
console.log(`\nAll document checks passed (${passed})`);
