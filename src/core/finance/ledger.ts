/**
 * Finance ledger: one list of money movements built from every place the app stores money,
 * with integer cents, explicit de-duplication rules and VAT. Pure module.
 *
 * Income
 *  - Issued invoice with recorded payments → each payment on its date (partial payments count).
 *  - Issued invoice marked "paid" without payment records → full gross on the invoice date.
 *  - Object advance (project_prepayments) → on its date (same rule as the object card).
 *  - Drafts and supplier invoices are never income.
 * Expenses
 *  - Scanned expense documents, manual receipts, object expenses, uploaded supplier invoices.
 *  - A supplier invoice linked to an expense document is counted once (the document).
 *  - The same purchase entered in two places (same amount + same day + similar name, or same
 *    receipt number) is counted once; same amount + same day with different names is only flagged.
 *  - Rows in the trash (deleted_at) are ignored.
 */
import { toCents, type Cents } from '../money';
import { compareReceipts, normalizeReceiptNumber } from '../receipts/dedupe';

type Row = Record<string, unknown>;

export type LedgerSources = {
  invoices?: Row[];
  invoicePayments?: Row[];
  prepayments?: Row[];
  expenseDocuments?: Row[];
  receipts?: Row[];
  projectExpenses?: Row[];
};

export type EntrySource =
  | 'invoice'
  | 'invoice_payment'
  | 'prepayment'
  | 'expense_document'
  | 'receipt'
  | 'project_expense'
  | 'supplier_invoice';

export type LedgerEntry = {
  kind: 'income' | 'expense';
  source: EntrySource;
  id: string;
  date: string; // YYYY-MM-DD
  cents: Cents; // gross, always > 0
  vatCents: Cents; // VAT part of cents (0 when unknown)
  label: string;
  category: string;
  projectId: string | null;
};

export type LedgerNote = { type: 'merged' | 'possible_duplicate' | 'no_date'; ids: string[]; label: string; cents: Cents };

const s = (v: unknown) => (typeof v === 'string' ? v : v == null ? '' : String(v));
const cents = (v: unknown): Cents => {
  const c = toCents(v);
  return c !== null && c > 0 ? c : 0;
};
const live = (r: Row) => !r.deleted_at;

/** Calendar day from ISO date/timestamp or EU DD.MM.YYYY; '' when unusable. */
export function dayOf(...candidates: unknown[]): string {
  for (const v of candidates) {
    const t = s(v).trim();
    let m = t.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return `${m[1]}-${m[2]}-${m[3]}`;
    m = t.match(/^(\d{1,2})[./](\d{1,2})[./](\d{4})$/);
    if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  }
  return '';
}

const isSupplierInvoice = (inv: Row) => inv.source === 'uploaded' || !!inv.uploaded_pdf_url;

export function buildLedger(src: LedgerSources): { entries: LedgerEntry[]; notes: LedgerNote[] } {
  const entries: LedgerEntry[] = [];
  const notes: LedgerNote[] = [];
  const invoices = (src.invoices ?? []).filter(live);
  const payments = (src.invoicePayments ?? []).filter(live);
  const paymentsByInvoice = new Map<string, Row[]>();
  for (const p of payments) {
    const k = s(p.invoice_id);
    paymentsByInvoice.set(k, [...(paymentsByInvoice.get(k) ?? []), p]);
  }

  // ---- income ----
  for (const inv of invoices) {
    if (isSupplierInvoice(inv)) continue;
    const gross = cents(inv.total_gross ?? inv.total);
    const net = toCents(inv.total_net);
    const vatShare = gross > 0 && net !== null && net >= 0 && net <= gross ? (gross - net) / gross : 0;
    const label = s(inv.document_number || inv.document_no || inv.client_name) || 'Рахунок';
    const projectId = s(inv.project_id) || null;
    const pays = paymentsByInvoice.get(s(inv.id));
    if (pays && pays.length > 0) {
      for (const p of pays) {
        const c = cents(p.amount);
        if (!c) continue;
        entries.push({
          kind: 'income', source: 'invoice_payment', id: s(p.id), date: dayOf(p.paid_at, p.created_at),
          cents: c, vatCents: Math.round(c * vatShare), label, category: 'invoice', projectId,
        });
      }
    } else if (inv.status === 'paid' && gross > 0) {
      entries.push({
        kind: 'income', source: 'invoice', id: s(inv.id), date: dayOf(inv.paid_at, inv.date, inv.invoice_date, inv.created_at),
        cents: gross, vatCents: Math.round(gross * vatShare), label, category: 'invoice', projectId,
      });
    }
  }
  for (const p of (src.prepayments ?? []).filter(live)) {
    const c = cents(p.amount);
    if (!c) continue;
    entries.push({
      kind: 'income', source: 'prepayment', id: s(p.id), date: dayOf(p.paid_at, p.created_at), cents: c, vatCents: 0,
      label: s(p.note) || 'Аванс', category: 'prepayment', projectId: s(p.project_id) || null,
    });
  }

  // ---- expenses ----
  type Exp = LedgerEntry & { merchant: string; receiptNumber: string };
  const exps: Exp[] = [];
  const docs = (src.expenseDocuments ?? []).filter(live);
  const linkedInvoiceIds = new Set(docs.map((d) => s(d.invoice_id)).filter(Boolean));
  for (const d of docs) {
    const c = cents(d.total_amount);
    if (!c) continue;
    exps.push({
      kind: 'expense', source: 'expense_document', id: s(d.id), date: dayOf(d.document_date, d.created_at), cents: c,
      vatCents: Math.min(c, cents(d.vat_amount)), label: s(d.vendor_name) || 'Чек', category: s(d.expense_category) || 'other',
      projectId: s(d.project_id) || null, merchant: s(d.vendor_name), receiptNumber: s(d.document_number),
    });
  }
  for (const inv of invoices) {
    if (!isSupplierInvoice(inv) || linkedInvoiceIds.has(s(inv.id))) continue;
    const c = cents(inv.uploaded_amount ?? inv.total_gross ?? inv.total_net);
    if (!c) continue;
    const net = toCents(inv.total_net);
    exps.push({
      kind: 'expense', source: 'supplier_invoice', id: s(inv.id), date: dayOf(inv.date, inv.invoice_date, inv.created_at), cents: c,
      vatCents: net !== null && net <= c ? c - net : 0, label: s(inv.client_name || inv.document_number) || 'Рахунок постачальника',
      category: 'other', projectId: s(inv.project_id) || null, merchant: s(inv.client_name), receiptNumber: s(inv.document_number),
    });
  }
  for (const r of (src.receipts ?? []).filter(live)) {
    const c = cents(r.amount_gross || r.amount);
    if (!c) continue;
    exps.push({
      kind: 'expense', source: 'receipt', id: s(r.id), date: dayOf(r.receipt_date, r.created_at), cents: c,
      vatCents: Math.min(c, cents(r.vat_amount)), label: s(r.issuer_name || r.title) || 'Чек', category: s(r.category) || 'other',
      projectId: null, merchant: s(r.issuer_name || r.title), receiptNumber: '',
    });
  }
  for (const e of (src.projectExpenses ?? []).filter(live)) {
    const c = cents(e.amount);
    if (!c) continue;
    exps.push({
      kind: 'expense', source: 'project_expense', id: s(e.id), date: dayOf(e.expense_date, e.created_at), cents: c, vatCents: 0,
      label: s(e.title) || 'Витрата', category: s(e.category) || 'other', projectId: s(e.project_id) || null,
      merchant: s(e.title), receiptNumber: '',
    });
  }

  // cross-source de-duplication: keep the first (documents before receipts before object expenses).
  // A kept item can only matter for a new one if the amount is equal AND (same date → "likely" or
  // a same-day note, or same receipt number → "exact"). Candidates are indexed by those keys and
  // visited in insertion order, so results are identical to a full scan at ~O(n).
  const kept: Exp[] = [];
  const order = new Map<Exp, number>();
  const index = new Map<string, Exp[]>();
  const keysOf = (e: Exp) => {
    const keys: string[] = [];
    if (e.date) keys.push(`${e.cents}|d|${e.date}`);
    const n = normalizeReceiptNumber(e.receiptNumber);
    if (n.length >= 3) keys.push(`${e.cents}|n|${n}`);
    return keys;
  };
  for (const e of exps) {
    let merged = false;
    const seen = new Set<Exp>();
    for (const key of keysOf(e)) for (const k of index.get(key) ?? []) seen.add(k);
    const candidates = [...seen].sort((a, b) => order.get(a)! - order.get(b)!);
    for (const k of candidates) {
      if (k.source === e.source) continue;
      const cmp = compareReceipts(
        { merchant: k.merchant, date: k.date, total: k.cents / 100, receiptNumber: k.receiptNumber },
        { merchant: e.merchant, date: e.date, total: e.cents / 100, receiptNumber: e.receiptNumber },
      );
      if (cmp && (cmp.level === 'exact' || cmp.level === 'likely')) {
        notes.push({ type: 'merged', ids: [k.id, e.id], label: `${k.label} = ${e.label}`, cents: e.cents });
        if (!k.projectId && e.projectId) k.projectId = e.projectId;
        merged = true;
        break;
      }
      if (k.date && k.date === e.date) {
        notes.push({ type: 'possible_duplicate', ids: [k.id, e.id], label: `${k.label} / ${e.label}`, cents: e.cents });
      }
    }
    if (!merged) {
      order.set(e, kept.length);
      kept.push(e);
      for (const key of keysOf(e)) {
        const bucket = index.get(key);
        if (bucket) bucket.push(e);
        else index.set(key, [e]);
      }
    }
  }
  for (const { merchant: _m, receiptNumber: _r, ...e } of kept) entries.push(e);

  for (const e of entries) {
    if (!e.date) notes.push({ type: 'no_date', ids: [e.id], label: e.label, cents: e.cents });
  }
  return { entries, notes };
}

export type Period = { from: string; to: string }; // inclusive YYYY-MM-DD

export function periodOf(kind: 'month' | 'quarter' | 'year', year: number, index = 0): Period {
  const pad = (n: number) => String(n).padStart(2, '0');
  const last = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate(); // m is 1-based
  if (kind === 'year') return { from: `${year}-01-01`, to: `${year}-12-31` };
  if (kind === 'quarter') {
    const m1 = index * 3 + 1;
    return { from: `${year}-${pad(m1)}-01`, to: `${year}-${pad(m1 + 2)}-${last(year, m1 + 2)}` };
  }
  return { from: `${year}-${pad(index + 1)}-01`, to: `${year}-${pad(index + 1)}-${last(year, index + 1)}` };
}

export type Summary = {
  incomeCents: Cents;
  expenseCents: Cents;
  netCents: Cents;
  vatOutCents: Cents;
  vatInCents: Cents;
  vatBalanceCents: Cents; // > 0: to pay, < 0: to reclaim
  incomeNetCents: Cents;
  expenseNetCents: Cents;
  byCategory: Array<{ category: string; cents: Cents }>;
};

export function summarize(entries: LedgerEntry[], p: Period): Summary {
  let inc = 0, exp = 0, vOut = 0, vIn = 0;
  const cat = new Map<string, Cents>();
  for (const e of entries) {
    if (!e.date || e.date < p.from || e.date > p.to) continue;
    if (e.kind === 'income') {
      inc += e.cents;
      vOut += e.vatCents;
    } else {
      exp += e.cents;
      vIn += e.vatCents;
      cat.set(e.category, (cat.get(e.category) ?? 0) + e.cents);
    }
  }
  return {
    incomeCents: inc,
    expenseCents: exp,
    netCents: inc - exp,
    vatOutCents: vOut,
    vatInCents: vIn,
    vatBalanceCents: vOut - vIn,
    incomeNetCents: inc - vOut,
    expenseNetCents: exp - vIn,
    byCategory: [...cat.entries()].map(([category, c]) => ({ category, cents: c })).sort((a, b) => b.cents - a.cents),
  };
}

/** Monthly income/expense series for a calendar year (12 entries). */
export function monthlySeries(entries: LedgerEntry[], year: number): Array<{ incomeCents: Cents; expenseCents: Cents }> {
  const out = Array.from({ length: 12 }, () => ({ incomeCents: 0, expenseCents: 0 }));
  for (const e of entries) {
    if (!e.date.startsWith(`${year}-`)) continue;
    const m = Number(e.date.slice(5, 7)) - 1;
    if (e.kind === 'income') out[m].incomeCents += e.cents;
    else out[m].expenseCents += e.cents;
  }
  return out;
}

/** Income-tax reserve on profit before VAT; rate in percent (0–60). Never negative. */
export function incomeTaxReserve(summary: Summary, ratePct: number): Cents {
  if (!Number.isFinite(ratePct) || ratePct <= 0) return 0;
  const profit = summary.incomeNetCents - summary.expenseNetCents;
  return profit > 0 ? Math.round((profit * Math.min(ratePct, 60)) / 100) : 0;
}

/** Issued invoices still to be paid: gross minus recorded payments; drafts excluded. */
export function outstandingInvoices(invoices: Row[], payments: Row[]): { cents: Cents; count: number } {
  const paid = new Map<string, Cents>();
  for (const p of payments.filter(live)) paid.set(s(p.invoice_id), (paid.get(s(p.invoice_id)) ?? 0) + cents(p.amount));
  let total = 0, count = 0;
  for (const inv of invoices.filter(live)) {
    if (isSupplierInvoice(inv) || inv.status === 'paid' || inv.status === 'draft' || inv.status === 'cancelled') continue;
    const due = cents(inv.total_gross ?? inv.total) - (paid.get(s(inv.id)) ?? 0);
    if (due > 0) {
      total += due;
      count += 1;
    }
  }
  return { cents: total, count };
}
