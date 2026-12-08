/**
 * Money as integer cents. No floats in sums (ТЗ етап 11: точні десяткові значення).
 * Max safe: ±90 trillion € — enough.
 */
export type Cents = number;

/** Parse "1.234,56", "1234.56", "1 234,5", 12.3 → cents. Returns null for junk. */
export function toCents(v: unknown): Cents | null {
  if (typeof v === 'number') return Number.isFinite(v) ? Math.round(v * 100) : null;
  if (typeof v !== 'string') return null;
  let s = v.trim().replace(/[\s\u00a0€$£₴zł]/g, '');
  if (!s) return null;
  const neg = s.startsWith('-');
  if (neg) s = s.slice(1);
  let intPart: string;
  let frac = '';
  let m: RegExpMatchArray | null;
  if (/^\d+$/.test(s)) intPart = s;
  else if ((m = s.match(/^(\d+)[.,](\d+)$/))) {
    // "1.234" / "12,500" = thousands; "0.105", "12.5", "1234.567" = decimal
    if (m[2].length === 3 && m[1].length <= 3 && m[1] !== '0') intPart = m[1] + m[2];
    else [intPart, frac] = [m[1], m[2]];
  } else if ((m = s.match(/^(\d{1,3}(?:\.\d{3})+)(?:,(\d+))?$/))) [intPart, frac] = [m[1].replace(/\./g, ''), m[2] ?? ''];
  else if ((m = s.match(/^(\d{1,3}(?:,\d{3})+)(?:\.(\d+))?$/))) [intPart, frac] = [m[1].replace(/,/g, ''), m[2] ?? ''];
  else return null;
  if (!intPart && !frac) return null;
  const f = (frac + '00').slice(0, 3);
  // round half up on the third decimal
  let cents = Number(intPart || '0') * 100 + Number(f.slice(0, 2));
  if (Number(f[2]) >= 5) cents += 1;
  return neg ? -cents : cents;
}

/** Multiply cents by a decimal quantity, rounding half away from zero. */
export function mulCents(c: Cents, qty: number): Cents {
  const r = c * qty;
  return Math.sign(r) * Math.round(Math.abs(r) + 1e-9);
}

export function sumCents(list: Cents[]): Cents {
  return list.reduce((a, b) => a + b, 0);
}

/** Percentage of an amount, e.g. pct(10000, 21) = 2100. */
export function pctCents(c: Cents, percent: number): Cents {
  return mulCents(c, percent / 100);
}

export function formatCents(c: Cents, currency = 'EUR', locale = 'uk-UA'): string {
  return new Intl.NumberFormat(locale, { style: 'currency', currency, currencyDisplay: 'narrowSymbol', minimumFractionDigits: 2 }).format(c / 100);
}
