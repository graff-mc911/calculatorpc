/** Table data for finance reports (PDF / Excel / CSV share the same rows). Pure module. */
import type { LedgerEntry, Period, Summary } from './ledger';
import { docT, type DocKey } from '../../i18n/docs';

const SOURCE_KEY: Record<LedgerEntry['source'], DocKey> = {
  invoice: 'srcInvoice',
  invoice_payment: 'srcInvoicePayment',
  prepayment: 'srcPrepayment',
  expense_document: 'srcExpenseDocument',
  receipt: 'srcReceipt',
  project_expense: 'srcProjectExpense',
  supplier_invoice: 'srcSupplierInvoice',
};
export const sourceLabel = (s: LedgerEntry['source'], lang = 'uk') => docT(lang)(SOURCE_KEY[s]);

const eur = (c: number) => Math.round(c) / 100;

export function reportTables(entries: LedgerEntry[], p: Period, s: Summary, catLabel: (c: string) => string, lang = 'uk') {
  const dt = docT(lang);
  const inPeriod = entries
    .filter((e) => e.date && e.date >= p.from && e.date <= p.to)
    .sort((a, b) => a.date.localeCompare(b.date) || a.kind.localeCompare(b.kind));
  const summary: Array<[string, number]> = [
    [dt('sumIncome'), eur(s.incomeCents)],
    [dt('sumExpenses'), eur(s.expenseCents)],
    [dt('sumNet'), eur(s.netCents)],
    [dt('sumVatOut'), eur(s.vatOutCents)],
    [dt('sumVatIn'), eur(s.vatInCents)],
    [s.vatBalanceCents >= 0 ? dt('sumVatDue') : dt('sumVatRefund'), eur(Math.abs(s.vatBalanceCents))],
  ];
  const categories: Array<[string, number]> = s.byCategory.map((c) => [catLabel(c.category), eur(c.cents)]);
  const rows = inPeriod.map((e) => ({
    date: e.date,
    kind: e.kind === 'income' ? dt('kindIncome') : dt('kindExpense'),
    source: dt(SOURCE_KEY[e.source]),
    label: e.label,
    category: e.kind === 'expense' ? catLabel(e.category) : '',
    amount: eur(e.kind === 'income' ? e.cents : -e.cents),
    vat: eur(e.vatCents),
  }));
  return { summary, categories, rows };
}

export function reportFileStem(p: Period): string {
  return `maistro-finance-${p.from}_${p.to}`;
}
