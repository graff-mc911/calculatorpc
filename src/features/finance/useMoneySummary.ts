import { useQuery } from '@tanstack/react-query';
import { supabase } from '../../lib/supabase';
import type { MoneyTotals } from '../../lib/homeMoney';
import {
  buildLedger,
  monthlySeries,
  outstandingInvoices,
  periodOf,
  summarize,
  type LedgerEntry,
  type LedgerNote,
  type LedgerSources,
} from '../../core/finance/ledger';

type InvoiceRow = {
  id: string;
  status?: string;
  date?: string | null;
  due_date?: string | null;
  created_at?: string | null;
  total_gross?: number | string | null;
  total_net?: number | string | null;
  total?: number | string | null;
  source?: string | null;
  uploaded_pdf_url?: string | null;
  uploaded_amount?: number | string | null;
  document_number?: string | null;
  document_no?: string | null;
  client_name?: string | null;
  clients?: { name?: string } | { name?: string }[] | null;
  [key: string]: unknown;
};

export type MoneySummary = {
  userId: string | undefined;
  invoices: InvoiceRow[];
  /** Invoices the user issued (not uploaded supplier invoices). */
  incomeInvoices: InvoiceRow[];
  /** Current calendar year, in euros (derived from exact cents). */
  money: MoneyTotals;
  /** Issued, not fully paid (gross minus recorded payments), euros. Drafts excluded. */
  unpaidTotal: number;
  unpaidCount: number;
  entries: LedgerEntry[];
  notes: LedgerNote[];
  /** Tables that could not be read (e.g. not created yet) — their money is not in the totals. */
  missingSources: string[];
  isLoading: boolean;
};

type Row = Record<string, unknown>;
const SOURCES: Array<[keyof LedgerSources, string, string]> = [
  ['invoices', 'invoices', '*, clients(name)'],
  ['invoicePayments', 'invoice_payments', '*'],
  ['prepayments', 'project_prepayments', '*'],
  ['expenseDocuments', 'expense_documents', '*'],
  ['receipts', 'receipts', '*'],
  ['projectExpenses', 'project_expenses', '*'],
];

async function fetchAll(): Promise<{ sources: LedgerSources; missing: string[] }> {
  const results = await Promise.all(
    SOURCES.map(async ([key, table, select]) => {
      const rows: Row[] = [];
      for (let from = 0; ; from += 1000) {
        const { data, error } = await supabase.from(table).select(select).range(from, from + 999);
        if (error) return { key, table, rows: null };
        rows.push(...((data || []) as unknown as Row[]));
        if (!data || data.length < 1000) break;
      }
      return { key, table, rows };
    })
  );
  const sources: LedgerSources = {};
  const missing: string[] = [];
  for (const r of results) {
    if (r.rows) sources[r.key] = r.rows;
    else missing.push(r.table);
  }
  return { sources, missing };
}

const MONTH_NAMES = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];

/**
 * Single source for the money numbers shown on Home and Finance: one ledger built from
 * invoices, payments, advances, scanned documents, receipts and object expenses (see core/finance/ledger).
 */
export function useMoneySummary(now: Date = new Date()): MoneySummary {
  const { data: session } = useQuery({
    queryKey: ['session'],
    queryFn: async () => {
      const { data } = await supabase.auth.getSession();
      return data.session;
    },
  });
  const userId = session?.user?.id;

  const q = useQuery({
    queryKey: ['finance-ledger', userId],
    queryFn: fetchAll,
    enabled: !!userId,
    // money changes on many screens; always refresh when Home/Finance opens
    staleTime: 0,
  });

  const sources = q.data?.sources ?? {};
  const invoices = (sources.invoices ?? []) as InvoiceRow[];
  const isUploaded = (inv: InvoiceRow) => inv.source === 'uploaded' || !!inv.uploaded_pdf_url;
  const incomeInvoices = invoices
    .filter((inv) => !isUploaded(inv) && !inv.deleted_at)
    .sort((a, b) => String(b.created_at ?? '').localeCompare(String(a.created_at ?? '')));

  const { entries, notes } = buildLedger(sources);
  const year = now.getFullYear();
  const yearSum = summarize(entries, periodOf('year', year));
  const series = monthlySeries(entries, year);
  const money: MoneyTotals = {
    received: yearSum.incomeCents / 100,
    spent: yearSum.expenseCents / 100,
    profit: yearSum.netCents / 100,
    months: series.map((m, i) => ({ month: MONTH_NAMES[i], income: m.incomeCents / 100, expenses: m.expenseCents / 100 })),
  };
  const out = outstandingInvoices(invoices as Row[], (sources.invoicePayments ?? []) as Row[]);

  return {
    userId,
    invoices,
    incomeInvoices,
    money,
    unpaidTotal: out.cents / 100,
    unpaidCount: out.count,
    entries,
    notes,
    missingSources: q.data?.missing ?? [],
    isLoading: q.isLoading,
  };
}

export function formatEur(v: number, fractionDigits = 0): string {
  return (
    new Intl.NumberFormat('de-DE', {
      minimumFractionDigits: fractionDigits,
      maximumFractionDigits: fractionDigits,
    }).format(v) + ' €'
  );
}
