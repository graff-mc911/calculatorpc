import { useQuery } from '@tanstack/react-query';
import { supabase } from '../../lib/supabase';
import { computeHomeMoney, type MoneyTotals } from '../../lib/homeMoney';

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
  money: MoneyTotals;
  /** Issued but not paid yet (draft + sent), gross. */
  unpaidTotal: number;
  isLoading: boolean;
};

/**
 * Single source for the money numbers shown on Home and Finance.
 * Shares react-query cache keys with the legacy pages, so no extra requests.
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

  const invoicesQ = useQuery({
    queryKey: ['invoices', userId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('invoices')
        .select('*, clients(name)')
        .eq('user_id', userId || '')
        .order('created_at', { ascending: false });
      if (error) throw error;
      return (data || []) as InvoiceRow[];
    },
    enabled: !!userId,
  });

  const expensesQ = useQuery({
    queryKey: ['expense_documents', userId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('expense_documents')
        .select('*')
        .eq('user_id', userId || '');
      if (error) throw error;
      return data || [];
    },
    enabled: !!userId,
  });

  const invoices = invoicesQ.data || [];
  const expenseDocuments = expensesQ.data || [];

  const isUploaded = (inv: InvoiceRow) => inv.source === 'uploaded' || !!inv.uploaded_pdf_url;
  const uploadedInvoices = invoices.filter(isUploaded);
  const incomeInvoices = invoices.filter((inv) => !isUploaded(inv));

  // A supplier invoice already linked to an expense document must not be counted twice.
  const expenseInvoiceIds = new Set(
    expenseDocuments
      .map((exp: { invoice_id?: string | null }) => exp.invoice_id)
      .filter((id): id is string => !!id),
  );
  const uploadedExpenses = uploadedInvoices
    .filter((inv) => !expenseInvoiceIds.has(inv.id))
    .map((inv) => ({
      total_amount: Number(inv.uploaded_amount ?? inv.total_gross ?? inv.total_net ?? 0),
      document_date: inv.date || inv.created_at,
      created_at: inv.created_at,
    }));

  const money = computeHomeMoney(incomeInvoices, [...expenseDocuments, ...uploadedExpenses], now);

  const unpaidTotal = incomeInvoices
    .filter((inv) => inv.status === 'sent' || inv.status === 'draft')
    .reduce((sum, inv) => sum + Number(inv.total_gross || 0), 0);

  return {
    userId,
    invoices,
    incomeInvoices,
    money,
    unpaidTotal,
    isLoading: invoicesQ.isLoading || expensesQ.isLoading,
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
