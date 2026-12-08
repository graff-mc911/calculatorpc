import type { IsoDate } from './month';

export const EVENT_KINDS = ['work', 'visit', 'meeting', 'delivery', 'payment', 'other'] as const;
export type EventKind = (typeof EVENT_KINDS)[number];

export const EVENT_KIND_LABEL: Record<EventKind, string> = {
  work: 'Роботи',
  visit: 'Виїзд / замір',
  meeting: 'Зустріч',
  delivery: 'Доставка',
  payment: 'Оплата',
  other: 'Інше',
};

export type CalendarEventInput = {
  title: string;
  kind: EventKind;
  event_date: IsoDate;
  start_time?: string | null;
  end_time?: string | null;
  project_id?: string | null;
  notes?: string | null;
};

/** Client-side validation; returns an error message or null. */
export function validateEvent(input: CalendarEventInput): string | null {
  if (!input.title.trim()) return 'Вкажіть назву події';
  if (input.title.trim().length > 200) return 'Назва задовга (до 200 символів)';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.event_date)) return 'Вкажіть дату';
  if (input.start_time && input.end_time && input.end_time < input.start_time) {
    return 'Кінець не може бути раніше початку';
  }
  if (input.notes && input.notes.length > 2000) return 'Нотатка задовга (до 2000 символів)';
  return null;
}
