/**
 * Duplicate detection for receipts and expense documents. Pure module.
 *
 * Levels:
 *  - exact:    same file (SHA-256), or same merchant + same receipt number
 *  - likely:   same amount, same day, similar merchant
 *  - possible: same amount, ±3 days, similar or unknown merchant
 * Different amounts are never flagged (a shop visited twice a day is normal).
 */
import { toCents, type Cents } from '../money';

export type ReceiptLike = {
  id?: string;
  merchant: string | null | undefined;
  date: string | null | undefined; // YYYY-MM-DD
  total: unknown; // number or "17,59"
  receiptNumber?: string | null;
  fileSha256?: string | null;
};

export type DuplicateLevel = 'exact' | 'likely' | 'possible';
export type DuplicateMatch<T> = { item: T; level: DuplicateLevel; reasons: string[] };

const LEGAL_SUFFIX = /\b(s\.?l\.?u?|s\.?a\.?|gmbh|ag|kg|ltd|llc|sas|srl|tov|тов|фоп)\b/g;

export function normalizeMerchant(s: string | null | undefined): string {
  return String(s ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(LEGAL_SUFFIX, ' ')
    .replace(/[^a-z0-9а-яіїєґ]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

export function normalizeReceiptNumber(s: string | null | undefined): string {
  return String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^0+/, '');
}

/** Similar when one normalised name contains the other, or they share the first word (≥3 letters). */
export function merchantsSimilar(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = normalizeMerchant(a);
  const y = normalizeMerchant(b);
  if (!x || !y) return false;
  if (x === y || x.includes(y) || y.includes(x)) return true;
  const fx = x.split(' ')[0];
  const fy = y.split(' ')[0];
  return fx.length >= 3 && fx === fy;
}

function dayDiff(a: string, b: string): number | null {
  const ta = Date.parse(`${a}T00:00:00Z`);
  const tb = Date.parse(`${b}T00:00:00Z`);
  if (!Number.isFinite(ta) || !Number.isFinite(tb)) return null;
  return Math.round(Math.abs(ta - tb) / 86_400_000);
}

export function compareReceipts(a: ReceiptLike, b: ReceiptLike): { level: DuplicateLevel; reasons: string[] } | null {
  if (a.fileSha256 && b.fileSha256 && a.fileSha256 === b.fileSha256) {
    return { level: 'exact', reasons: ['той самий файл'] };
  }
  const na = normalizeReceiptNumber(a.receiptNumber);
  const nb = normalizeReceiptNumber(b.receiptNumber);
  const sameMerchant = merchantsSimilar(a.merchant, b.merchant);
  if (na && na === nb && na.length >= 3 && sameMerchant) {
    return { level: 'exact', reasons: ['той самий номер чека', 'той самий продавець'] };
  }
  const ca: Cents | null = toCents(a.total);
  const cb: Cents | null = toCents(b.total);
  if (ca === null || cb === null || ca <= 0 || ca !== cb) return null;
  const days = a.date && b.date ? dayDiff(a.date, b.date) : null;
  if (days === null || days > 3) return null;
  const unknownMerchant = !normalizeMerchant(a.merchant) || !normalizeMerchant(b.merchant);
  if (days === 0 && sameMerchant) return { level: 'likely', reasons: ['та сама сума', 'та сама дата', 'той самий продавець'] };
  if (sameMerchant || unknownMerchant) {
    return { level: 'possible', reasons: ['та сама сума', days === 0 ? 'та сама дата' : `різниця ${days} дн.`] };
  }
  return null;
}

const RANK: Record<DuplicateLevel, number> = { exact: 0, likely: 1, possible: 2 };

export function findDuplicates<T extends ReceiptLike>(candidate: ReceiptLike, existing: T[]): DuplicateMatch<T>[] {
  const out: DuplicateMatch<T>[] = [];
  for (const item of existing) {
    if (candidate.id && item.id === candidate.id) continue;
    const m = compareReceipts(candidate, item);
    if (m) out.push({ item, ...m });
  }
  return out.sort((x, y) => RANK[x.level] - RANK[y.level]);
}

/** Hex SHA-256 of bytes using Web Crypto (browser and Node ≥ 18). */
export async function sha256Hex(data: ArrayBuffer | Uint8Array): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', data as BufferSource);
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
}
