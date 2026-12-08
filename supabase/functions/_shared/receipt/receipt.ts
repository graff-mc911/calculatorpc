// Receipt recognition contract: strict JSON schema for the model, normalisation and
// consistency checks of its answer. Pure — no Deno APIs, unit-tested with tsx.

/** Same vocabulary as the app's expense categories (src/lib/expenseCategories.ts), minus salary. */
export const RECEIPT_CATEGORIES = ['materials', 'tools', 'transport', 'subcontractor', 'other'] as const;
export const PAYMENT_METHODS = ['cash', 'card', 'transfer', 'paypal', 'other', ''] as const;

const nullableNumber = { type: ['number', 'null'] };

export const RECEIPT_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'is_receipt', 'merchant', 'merchant_tax_id', 'date', 'receipt_number', 'currency', 'total', 'net',
    'taxes', 'payment_method', 'category', 'items', 'confidence',
  ],
  properties: {
    is_receipt: { type: 'boolean' },
    merchant: { type: 'string' },
    merchant_tax_id: { type: 'string' },
    date: { type: 'string', description: 'YYYY-MM-DD or empty string' },
    receipt_number: { type: 'string' },
    currency: { type: 'string', description: 'ISO 4217' },
    total: nullableNumber,
    net: nullableNumber,
    taxes: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['rate', 'base', 'amount'],
        properties: { rate: nullableNumber, base: nullableNumber, amount: nullableNumber },
      },
    },
    payment_method: { type: 'string', enum: [...PAYMENT_METHODS] },
    category: { type: 'string', enum: [...RECEIPT_CATEGORIES] },
    items: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['name', 'quantity', 'total'],
        properties: { name: { type: 'string' }, quantity: nullableNumber, total: nullableNumber },
      },
    },
    confidence: { type: 'string', enum: ['low', 'medium', 'high'] },
  },
} as const;

export function receiptPrompt(today: string): string {
  return `You extract data from a photo of ONE purchase receipt or simplified invoice for a construction/renovation
business (EU, often Spain or Germany). Answer only with JSON matching the schema.

Rules:
- If the image is not a receipt or invoice, set is_receipt=false and leave other fields empty/null.
- Never invent values. Unreadable → empty string or null. Use confidence "low" when the photo is blurry or cut.
- Dates on EU receipts are DD/MM/YYYY or DD.MM.YY (never US order). Output YYYY-MM-DD. Today is ${today}.
- Amounts: decimal comma "17,59" means 17.59. Output JSON numbers with a dot.
- total = final amount paid (TOTAL, Importe total, Total a pagar, Summe, Gesamt, Zu zahlen).
  Do NOT use IVA / MwSt / Base imponible / Cuota lines as total.
- net = total without VAT if printed, else null. taxes = one entry per VAT rate printed (rate in %, base, amount).
- merchant = trade name at the top, not the street address. merchant_tax_id = CIF/NIF/USt-IdNr if printed.
- payment_method: TARJETA/CARD/EC/Visa → "card"; EFECTIVO/BAR/cash → "cash"; else "" if not printed.
- category: building materials / hardware store → "materials"; tools, machine rental → "tools";
  fuel, parking, tolls, vehicle → "transport"; work done by another company → "subcontractor"; anything else → "other".
- items: readable line items with their line total; max 40 items.`;
}

export type ReceiptTax = { rate: number | null; base: number | null; amount: number | null };
export type ReceiptItem = { name: string; quantity: number | null; total: number | null };

export type Receipt = {
  is_receipt: boolean;
  merchant: string;
  merchant_tax_id: string;
  date: string;
  receipt_number: string;
  currency: string;
  total: number | null;
  net: number | null;
  taxes: ReceiptTax[];
  payment_method: (typeof PAYMENT_METHODS)[number];
  category: (typeof RECEIPT_CATEGORIES)[number];
  items: ReceiptItem[];
  confidence: 'low' | 'medium' | 'high';
};

export type ReceiptWarning =
  | 'not_a_receipt'
  | 'no_total'
  | 'date_in_future'
  | 'date_too_old'
  | 'items_sum_mismatch'
  | 'tax_mismatch'
  | 'low_confidence';

/** "1.234,56" / "1,234.56" / "17,59 €" / 17.59 → 17.59; anything else → null. */
export function parseAmount(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? Math.round(v * 100) / 100 : null;
  if (typeof v !== 'string') return null;
  let s = v.replace(/\s| /g, '').replace(/[€$£]|EUR/gi, '');
  if (!/^-?[\d.,]+$/.test(s)) return null;
  if (s.includes(',') && s.includes('.')) {
    s = s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  } else if (s.includes(',')) {
    const parts = s.split(',');
    s = parts[parts.length - 1].length <= 2 ? `${parts.slice(0, -1).join('')}.${parts[parts.length - 1]}` : s.replace(/,/g, '');
  }
  const n = Number(s);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}

/** Accepts YYYY-MM-DD, DD/MM/YYYY, DD.MM.YY → YYYY-MM-DD, or '' when invalid. */
export function normalizeDate(v: unknown): string {
  if (typeof v !== 'string') return '';
  const s = v.trim().replace(/[T\s]\d{1,2}:\d{2}(:\d{2})?.*$/, '');
  let y: number, m: number, d: number;
  let mt = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (mt) [y, m, d] = [Number(mt[1]), Number(mt[2]), Number(mt[3])];
  else if ((mt = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{2}|\d{4})$/))) {
    [d, m, y] = [Number(mt[1]), Number(mt[2]), Number(mt[3])];
    if (y < 100) y += 2000;
  } else return '';
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return '';
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

const str = (v: unknown, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const cents = (n: number) => Math.round(n * 100);

/**
 * Normalise model output and run consistency checks. Values that fail checks are kept
 * (the user confirms them on the review screen) but reported as warnings.
 */
export function normalizeReceipt(raw: unknown, today: string): { receipt: Receipt; warnings: ReceiptWarning[] } | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const warnings: ReceiptWarning[] = [];

  let merchant = str(r.merchant);
  if (/^(av\.?|avda\.?|calle|c\/|cif|nif)\b/i.test(merchant) || /^\d+$/.test(merchant)) merchant = '';
  const taxes: ReceiptTax[] = (Array.isArray(r.taxes) ? r.taxes : []).slice(0, 5).map((t) => {
    const o = (t ?? {}) as Record<string, unknown>;
    return { rate: parseAmount(o.rate), base: parseAmount(o.base), amount: parseAmount(o.amount) };
  });
  const items: ReceiptItem[] = (Array.isArray(r.items) ? r.items : []).slice(0, 40).map((it) => {
    const o = (it ?? {}) as Record<string, unknown>;
    return { name: str(o.name, 120), quantity: parseAmount(o.quantity), total: parseAmount(o.total) };
  }).filter((it) => it.name);

  const payment = str(r.payment_method).toLowerCase();
  const category = str(r.category).toLowerCase();
  const currency = str(r.currency).toUpperCase();
  const receipt: Receipt = {
    is_receipt: r.is_receipt !== false,
    merchant,
    merchant_tax_id: str(r.merchant_tax_id, 40),
    date: normalizeDate(r.date),
    receipt_number: str(r.receipt_number, 60),
    currency: /^[A-Z]{3}$/.test(currency) ? currency : 'EUR',
    total: parseAmount(r.total),
    net: parseAmount(r.net),
    taxes,
    payment_method: (PAYMENT_METHODS as readonly string[]).includes(payment) ? (payment as Receipt['payment_method']) : '',
    category: (RECEIPT_CATEGORIES as readonly string[]).includes(category) ? (category as Receipt['category']) : 'other',
    items,
    confidence: r.confidence === 'high' || r.confidence === 'medium' ? r.confidence : 'low',
  };

  if (!receipt.is_receipt) warnings.push('not_a_receipt');
  if (receipt.total === null || receipt.total <= 0) warnings.push('no_total');
  if (receipt.date) {
    const dayMs = 86_400_000;
    const diff = (Date.parse(`${receipt.date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / dayMs;
    if (diff > 1) warnings.push('date_in_future');
    if (diff < -365 * 6) warnings.push('date_too_old');
  }
  if (receipt.total !== null && items.length >= 2 && items.every((i) => i.total !== null)) {
    const sum = items.reduce((s, i) => s + cents(i.total as number), 0);
    if (Math.abs(sum - cents(receipt.total)) > 2) warnings.push('items_sum_mismatch');
  }
  if (receipt.total !== null && taxes.length > 0 && taxes.every((t) => t.base !== null && t.amount !== null)) {
    const sum = taxes.reduce((s, t) => s + cents(t.base as number) + cents(t.amount as number), 0);
    if (Math.abs(sum - cents(receipt.total)) > 2) warnings.push('tax_mismatch');
  }
  if (receipt.confidence === 'low') warnings.push('low_confidence');
  return { receipt, warnings };
}

/** Shape the existing app client (openaiReceiptOCR.ts) already understands, plus new fields. */
export function toLegacyPayload(receipt: Receipt, warnings: ReceiptWarning[]) {
  const vat = receipt.taxes.find((t) => t.amount !== null);
  const vatAmount = receipt.taxes.reduce((s, t) => s + (t.amount ?? 0), 0);
  return {
    date: receipt.date,
    total_amount: receipt.total ?? 0,
    currency: receipt.currency,
    merchant: receipt.merchant,
    category: receipt.category,
    payment_method: receipt.payment_method,
    receipt_number: receipt.receipt_number,
    items: receipt.items.map((i) => `${i.name}: ${i.total ?? ''}`.trim()).join('\n'),
    vat_rate: vat?.rate ?? 0,
    vat_amount: Math.round(vatAmount * 100) / 100,
    amount_net: receipt.net ?? 0,
    merchant_tax_id: receipt.merchant_tax_id,
    confidence: receipt.confidence,
    warnings,
    receipt,
  };
}
