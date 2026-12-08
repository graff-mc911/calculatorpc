import { buildLedger, dayOf, incomeTaxReserve, monthlySeries, outstandingInvoices, periodOf, summarize } from '../src/core/finance/ledger.ts';

let failed = 0;
let passed = 0;
const ok = (c: boolean, m: string) => (c ? passed++ : (failed++, console.error(`FAIL: ${m}`)));

ok(dayOf('2026-12-05T23:30:00+01:00') === '2026-12-05', 'timestamp → local calendar day as written');
ok(dayOf('05.12.2026') === '2026-12-05' && dayOf('', null, '2026-01-02') === '2026-01-02', 'EU date + fallback');
const y = periodOf('year', 2026);
ok(periodOf('quarter', 2026, 0).to === '2026-03-31' && periodOf('month', 2028, 1).to === '2028-02-29', 'periods (leap year)');

const { entries, notes } = buildLedger({
  invoices: [
    { id: 'i1', status: 'paid', date: '2026-03-10', total_gross: '1210.00', total_net: 1000, document_number: 'R-1' }, // no payments → full
    { id: 'i2', status: 'sent', date: '2026-04-01', total_gross: 2420, total_net: 2000, project_id: 'p1' }, // partial payments
    { id: 'i3', status: 'draft', date: '2026-04-02', total_gross: 999 }, // draft: never income
    { id: 'i4', status: 'paid', source: 'uploaded', date: '2026-04-03', uploaded_amount: 300, total_net: 247.93 }, // supplier, linked below
    { id: 'i5', status: 'paid', source: 'uploaded', date: '2026-04-04', uploaded_amount: 50 }, // supplier, not linked
    { id: 'i6', status: 'paid', date: '2026-05-01', total_gross: 100, deleted_at: '2026-05-02' }, // trashed
  ],
  invoicePayments: [
    { id: 'pay1', invoice_id: 'i2', amount: '1210', paid_at: '2026-04-05' },
    { id: 'pay2', invoice_id: 'i2', amount: 605, paid_at: '2026-05-05' },
  ],
  prepayments: [{ id: 'pre1', project_id: 'p1', amount: 500, paid_at: '2026-02-01' }],
  expenseDocuments: [
    { id: 'd1', vendor_name: 'Leroy Merlin', document_number: 'T-1', document_date: '2026-04-03', total_amount: 300, vat_amount: 52.07, invoice_id: 'i4', expense_category: 'materials' },
    { id: 'd2', vendor_name: 'Mercadona', document_date: '2026-04-10', total_amount: '17,59', expense_category: 'other' },
    { id: 'd3', vendor_name: 'Bricomart', document_date: '2026-06-01', total_amount: 80, expense_category: 'materials' },
  ],
  projectExpenses: [
    { id: 'e1', project_id: 'p1', title: 'Mercadona', amount: 17.59, expense_date: '2026-04-10', category: 'other' }, // same purchase as d2
    { id: 'e2', project_id: 'p1', title: 'Плитка', amount: 80, expense_date: '2026-06-01', category: 'materials' }, // same amount/day, other name
    { id: 'e3', project_id: 'p1', title: 'Цемент', amount: 0.1, expense_date: '2026-06-02' },
    { id: 'e4', project_id: 'p1', title: 'Старе', amount: 10, expense_date: '2026-06-02', deleted_at: '2026-06-03' },
  ],
  receipts: [{ id: 'r1', title: 'Gasolinera', amount: 0.2, amount_gross: 60, vat_amount: 10.41, receipt_date: '2026-07-01', category: 'transport' }],
});

const sum = summarize(entries, y);
ok(sum.incomeCents === 121000 + 121000 + 60500 + 50000, 'income = paid invoice + 2 partial payments + advance');
ok(!entries.some((e) => e.id === 'i3' || e.id === 'i6'), 'draft and trashed invoice ignored');
ok(entries.filter((e) => e.kind === 'expense' && e.id === 'i4').length === 0, 'supplier invoice linked to a document counted once');
ok(entries.some((e) => e.id === 'i5' && e.kind === 'expense'), 'unlinked supplier invoice is an expense');
ok(!entries.some((e) => e.id === 'e1') && notes.some((n) => n.type === 'merged' && n.ids.includes('e1')), 'same purchase in two places merged once');
ok(entries.some((e) => e.id === 'e2') && notes.some((n) => n.type === 'possible_duplicate' && n.ids.includes('e2')), 'same amount/day, different names → kept and flagged');
ok(!entries.some((e) => e.id === 'e4'), 'trashed object expense ignored');
ok(sum.expenseCents === 30000 + 1759 + 8000 + 5000 + 8000 + 10 + 6000, 'expense total in exact cents');
ok(entries.find((e) => e.id === 'r1')?.cents === 6000, 'manual receipt uses gross amount');
ok(sum.vatOutCents === 21000 + 21000 + 10500, 'output VAT from invoice net/gross share');
ok(sum.vatInCents === 5207 + 1041, 'input VAT from documents');
ok(sum.vatBalanceCents === sum.vatOutCents - sum.vatInCents, 'VAT balance');
ok(sum.byCategory[0].category === 'materials' && sum.byCategory[0].cents === 30000 + 8000 + 8000, 'category breakdown');

// floating-point safety: 0.1 + 0.2 style sums stay exact
const many = buildLedger({ projectExpenses: Array.from({ length: 10 }, (_, i) => ({ id: `x${i}`, title: `t${i}`, amount: 0.1, expense_date: '2026-01-01' })) });
ok(summarize(many.entries, y).expenseCents === 100, '10 × 0,10 € = exactly 1,00 €');

const q2 = summarize(entries, periodOf('quarter', 2026, 1));
ok(q2.incomeCents === 121000 + 60500, 'quarter filter (April + May payments, not Feb advance or March invoice)');
const series = monthlySeries(entries, 2026);
ok(series[3].incomeCents === 121000 && series[4].incomeCents === 60500 && series[1].incomeCents === 50000, 'monthly series');

ok(incomeTaxReserve(sum, 20) === Math.round(((sum.incomeNetCents - sum.expenseNetCents) * 20) / 100), 'income tax reserve');
ok(incomeTaxReserve(sum, 0) === 0 && incomeTaxReserve({ ...sum, incomeNetCents: 0 }, 20) === 0, 'no reserve without rate or profit');

const out = outstandingInvoices(
  [
    { id: 'i2', status: 'sent', total_gross: 2420 },
    { id: 'i3', status: 'draft', total_gross: 999 },
    { id: 'i7', status: 'overdue', total_gross: 100 },
    { id: 'i8', status: 'sent', total_gross: 50, source: 'uploaded' },
  ],
  [{ invoice_id: 'i2', amount: 1210 }, { invoice_id: 'i2', amount: 605 }],
);
ok(out.cents === 60500 + 10000 && out.count === 2, 'outstanding = gross − payments; drafts and supplier invoices excluded');

const nodate = buildLedger({ expenseDocuments: [{ id: 'z', vendor_name: 'X', total_amount: 5 }] });
ok(nodate.notes.some((n) => n.type === 'no_date'), 'entries without a date reported');

// same document number + seller is the same purchase even days apart (indexed by number, not only by date)
const byNumber = buildLedger({
  expenseDocuments: [{ id: 'd1', document_date: '2026-01-01', total_amount: 10, vendor_name: 'OBI', document_number: 'A-123' }],
  invoices: [{ id: 'v1', source: 'uploaded', invoice_date: '2026-01-09', uploaded_amount: 10, client_name: 'OBI', document_number: 'a123' }],
});
ok(byNumber.entries.length === 1 && byNumber.notes.some((n) => n.type === 'merged'), 'same number + seller merged across 8 days');

if (failed) { console.error(`\n${failed} failed, ${passed} passed`); process.exit(1); }
console.log(`\nAll finance checks passed (${passed})`);
