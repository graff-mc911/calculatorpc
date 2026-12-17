/**
 * CSV for spreadsheets (Excel / LibreOffice / Numbers). Pure module.
 * - ';' separator and UTF-8 BOM: opens correctly in EU-locale Excel with Cyrillic text.
 * - Quotes fields containing separator, quotes or newlines.
 * - Neutralises spreadsheet formulas (CSV injection): cells starting with = + - @ tab CR
 *   get a leading apostrophe, unless they are plain numbers like -12.5.
 */
export type CsvColumn<T> = { key: string; header: string; get?: (row: T) => unknown };

const BOM = '﻿';
const FORMULA_START = /^[=+\-@\t\r]/;
const PLAIN_NUMBER = /^-?\d+(?:[.,]\d+)?$/;

export function csvCell(value: unknown, sep = ';'): string {
  if (value === null || value === undefined) return '';
  let s: string;
  if (value instanceof Date) s = value.toISOString();
  else if (typeof value === 'object') s = JSON.stringify(value);
  else s = String(value);
  if (FORMULA_START.test(s) && !PLAIN_NUMBER.test(s)) s = `'${s}`;
  if (s.includes(sep) || s.includes('"') || s.includes('\n') || s.includes('\r')) {
    s = `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function toCsv<T extends Record<string, unknown>>(rows: T[], columns: CsvColumn<T>[], sep = ';'): string {
  const head = columns.map((c) => csvCell(c.header, sep)).join(sep);
  const body = rows.map((r) => columns.map((c) => csvCell(c.get ? c.get(r) : r[c.key], sep)).join(sep));
  return BOM + [head, ...body].join('\r\n') + '\r\n';
}

/** Columns from the union of keys of all rows (for generic table dumps). */
export function autoColumns<T extends Record<string, unknown>>(rows: T[]): CsvColumn<T>[] {
  const keys: string[] = [];
  for (const r of rows) for (const k of Object.keys(r)) if (!keys.includes(k)) keys.push(k);
  return keys.map((k) => ({ key: k, header: k }));
}

/** Safe file name for ZIP entries: keeps letters (any script), digits, dot, dash, underscore. */
export function safeFileName(name: string, fallback = 'file'): string {
  const cleaned = name
    .normalize('NFC')
    // eslint-disable-next-line no-control-regex -- control characters are exactly what we strip
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_')
    .replace(/\s+/g, ' ')
    .replace(/^\.+/, '')
    .trim()
    .slice(0, 120);
  return cleaned || fallback;
}

const TRANSLIT: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'h', ґ: 'g', д: 'd', е: 'e', є: 'ie', ж: 'zh', з: 'z', и: 'y', і: 'i', ї: 'i', й: 'i',
  к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts',
  ч: 'ch', ш: 'sh', щ: 'shch', ь: '', ю: 'iu', я: 'ia', ы: 'y', э: 'e', ё: 'e', ъ: '',
};

/** ASCII-only file name for downloads (some browsers drop non-ASCII download names). */
export function asciiFileName(name: string, fallback = 'file'): string {
  const out = name
    .toLowerCase()
    .replace(/[а-яіїєґёыэъ]/g, (ch) => TRANSLIT[ch] ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '')
    .slice(0, 80);
  return out || fallback;
}

/** Download name of an object estimate PDF: "estimate-<ascii name>.pdf" / "cost-<ascii name>.pdf". */
export function projectPdfFileName(projectName: string, mode: 'client' | 'internal' = 'client'): string {
  const prefix = mode === 'internal' ? 'cost' : 'estimate';
  return `${prefix}-${asciiFileName(projectName, 'object').slice(0, 40).replace(/[-.]+$/, '')}.pdf`;
}
