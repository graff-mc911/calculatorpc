import { supabase } from './supabase';
import { findDuplicates, type DuplicateMatch, type ReceiptLike } from '../core/receipts/dedupe';
import { addDays, isIsoDate } from '../core/calendar/month';

export type SavedReceipt = ReceiptLike & {
  id: string;
  source: 'expense_documents' | 'receipts';
};

type Row = Record<string, unknown>;

const fromExpenseDoc = (r: Row): SavedReceipt => ({
  id: String(r.id),
  source: 'expense_documents',
  merchant: (r.vendor_name as string) ?? '',
  date: (r.document_date as string) ?? '',
  total: r.total_amount,
  receiptNumber: (r.document_number as string) ?? '',
  fileSha256: (r.file_sha256 as string) ?? null,
});

const fromReceipt = (r: Row): SavedReceipt => ({
  id: String(r.id),
  source: 'receipts',
  merchant: ((r.issuer_name as string) || (r.title as string)) ?? '',
  date: (r.receipt_date as string) ?? '',
  total: (r.amount_gross as number) || r.amount,
});

/**
 * Saved receipts that look like the candidate. Reads only the user's own rows (RLS):
 * scanned documents within ±3 days of the date, manual receipts in the same window,
 * and anything with the same file hash. Tables or columns that do not exist are skipped.
 */
export async function findReceiptDuplicates(candidate: ReceiptLike): Promise<DuplicateMatch<SavedReceipt>[]> {
  const pool: SavedReceipt[] = [];
  const date = candidate.date && isIsoDate(candidate.date) ? candidate.date : null;
  if (date) {
    const from = addDays(date, -3);
    const to = addDays(date, 3);
    const [docs, recs] = await Promise.all([
      supabase.from('expense_documents').select('*').gte('document_date', from).lte('document_date', to).limit(300),
      supabase.from('receipts').select('*').gte('receipt_date', from).lte('receipt_date', to).limit(300),
    ]);
    if (!docs.error) pool.push(...(docs.data as Row[]).filter((r) => !r.deleted_at).map(fromExpenseDoc));
    if (!recs.error) pool.push(...(recs.data as Row[]).filter((r) => !r.deleted_at).map(fromReceipt));
  }
  if (candidate.fileSha256) {
    const byHash = await supabase.from('expense_documents').select('*').eq('file_sha256', candidate.fileSha256).limit(5);
    if (!byHash.error) {
      for (const r of byHash.data as Row[]) {
        if (!pool.some((p) => p.source === 'expense_documents' && p.id === String(r.id))) pool.push(fromExpenseDoc(r));
      }
    }
  }
  return findDuplicates(candidate, pool);
}
