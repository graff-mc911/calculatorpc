/** Calendar helpers. Dates are local calendar days as 'YYYY-MM-DD' strings (no time zone shifts). */

export type IsoDate = string;

const pad = (n: number) => String(n).padStart(2, '0');

export function toIsoDate(d: Date): IsoDate {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function parseIsoDate(s: IsoDate): Date {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function isIsoDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  return toIsoDate(parseIsoDate(s)) === s;
}

export function addDays(s: IsoDate, n: number): IsoDate {
  const d = parseIsoDate(s);
  d.setDate(d.getDate() + n);
  return toIsoDate(d);
}

export function addMonths(year: number, month0: number, delta: number): { year: number; month0: number } {
  const total = year * 12 + month0 + delta;
  return { year: Math.floor(total / 12), month0: ((total % 12) + 12) % 12 };
}

/** 6×7 grid of days, weeks start on Monday. */
export function monthGrid(year: number, month0: number): { date: IsoDate; inMonth: boolean }[][] {
  const first = new Date(year, month0, 1);
  const offset = (first.getDay() + 6) % 7; // Monday = 0
  const start = toIsoDate(new Date(year, month0, 1 - offset));
  const weeks: { date: IsoDate; inMonth: boolean }[][] = [];
  for (let w = 0; w < 6; w += 1) {
    const row: { date: IsoDate; inMonth: boolean }[] = [];
    for (let d = 0; d < 7; d += 1) {
      const date = addDays(start, w * 7 + d);
      row.push({ date, inMonth: parseIsoDate(date).getMonth() === month0 });
    }
    weeks.push(row);
  }
  return weeks;
}

/** True when day lies within [start, end]; a missing end means a one-day span. */
export function inSpan(day: IsoDate, start: IsoDate | null, end: IsoDate | null): boolean {
  if (!start) return false;
  const last = end && end >= start ? end : start;
  return day >= start && day <= last;
}

export function groupByDate<T extends { event_date: IsoDate }>(items: T[]): Map<IsoDate, T[]> {
  const map = new Map<IsoDate, T[]>();
  for (const it of items) {
    const list = map.get(it.event_date);
    if (list) list.push(it);
    else map.set(it.event_date, [it]);
  }
  return map;
}

export const WEEKDAYS_UK = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд'];
export const MONTHS_UK = [
  'Січень', 'Лютий', 'Березень', 'Квітень', 'Травень', 'Червень',
  'Липень', 'Серпень', 'Вересень', 'Жовтень', 'Листопад', 'Грудень',
];

/** Genitive month names for "8 грудня". */
export const MONTHS_GEN_UK = [
  'січня', 'лютого', 'березня', 'квітня', 'травня', 'червня',
  'липня', 'серпня', 'вересня', 'жовтня', 'листопада', 'грудня',
];

/** '2026-12-05' → '05.12.2026'. */
export function formatDateUk(s: IsoDate): string {
  return s.split('-').reverse().join('.');
}
