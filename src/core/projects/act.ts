/** Act of completed works: lines and totals in exact cents. Pure module. */
import { mulCents, sumCents, toCents, type Cents } from '../money';

export type ActWork = { title: string; quantity: unknown; unit: string; unit_price: unknown; group_key?: string | null };
export type ActLine = { n: number; title: string; quantity: number; unit: string; priceCents: Cents; totalCents: Cents };

const UNIT_UK: Record<string, string> = { m2: 'м²', m3: 'м³', m: 'м', pcs: 'шт', h: 'год', kg: 'кг', l: 'л', set: 'компл.', day: 'дн.' };
export const unitLabel = (u: string) => UNIT_UK[u] ?? u;

export function actLines(works: ActWork[]): { lines: ActLine[]; totalCents: Cents } {
  const lines: ActLine[] = [];
  for (const w of works) {
    const q = Number(String(w.quantity ?? '').replace(',', '.'));
    const price = toCents(w.unit_price);
    if (!w.title?.trim() || !Number.isFinite(q) || q <= 0 || price === null || price < 0) continue;
    lines.push({ n: lines.length + 1, title: w.title.trim(), quantity: q, unit: unitLabel(w.unit), priceCents: price, totalCents: mulCents(price, q) });
  }
  return { lines, totalCents: sumCents(lines.map((l) => l.totalCents)) };
}

/** Short document number from the object id and date: A-20261208-1a2b. */
export function actNumber(projectId: string, isoDate: string): string {
  return `A-${isoDate.replace(/-/g, '')}-${projectId.replace(/-/g, '').slice(0, 4)}`;
}
