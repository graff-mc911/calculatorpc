/** Table data for finance reports (PDF / Excel / CSV share the same rows). Pure module. */
import type { LedgerEntry, Period, Summary } from './ledger';

export const SOURCE_LABEL: Record<LedgerEntry['source'], string> = {
  invoice: 'Рахунок (оплачено)',
  invoice_payment: 'Оплата за рахунком',
  prepayment: 'Аванс',
  expense_document: 'Документ витрат',
  receipt: 'Чек',
  project_expense: 'Витрата об’єкта',
  supplier_invoice: 'Рахунок постачальника',
};

const eur = (c: number) => Math.round(c) / 100;

export function reportTables(entries: LedgerEntry[], p: Period, s: Summary, catLabel: (c: string) => string) {
  const inPeriod = entries
    .filter((e) => e.date && e.date >= p.from && e.date <= p.to)
    .sort((a, b) => a.date.localeCompare(b.date) || a.kind.localeCompare(b.kind));
  const summary: Array<[string, number]> = [
    ['Отримано', eur(s.incomeCents)],
    ['Витрати', eur(s.expenseCents)],
    ['Чистий заробіток', eur(s.netCents)],
    ['ПДВ у рахунках', eur(s.vatOutCents)],
    ['ПДВ у витратах', eur(s.vatInCents)],
    [s.vatBalanceCents >= 0 ? 'ПДВ до сплати' : 'ПДВ до повернення', eur(Math.abs(s.vatBalanceCents))],
  ];
  const categories: Array<[string, number]> = s.byCategory.map((c) => [catLabel(c.category), eur(c.cents)]);
  const rows = inPeriod.map((e) => ({
    date: e.date,
    kind: e.kind === 'income' ? 'Дохід' : 'Витрата',
    source: SOURCE_LABEL[e.source],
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
