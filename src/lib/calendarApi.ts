import { fetchAllPages } from './paginate';
import { supabase } from './supabase';
import type { IsoDate } from '../core/calendar/month';
import { validateEvent, type CalendarEventInput, type EventKind } from '../core/calendar/events';

export { EVENT_KINDS, EVENT_KIND_LABEL, validateEvent } from '../core/calendar/events';
export type { CalendarEventInput, EventKind } from '../core/calendar/events';

export type CalendarEvent = {
  id: string;
  owner_id: string;
  project_id: string | null;
  title: string;
  kind: EventKind;
  event_date: IsoDate;
  start_time: string | null;
  end_time: string | null;
  notes: string | null;
  done: boolean;
  created_at: string;
  updated_at: string;
};

export class CalendarNotReadyError extends Error {
  constructor() {
    super('CALENDAR_NOT_READY');
    this.name = 'CalendarNotReadyError';
  }
}

function missing(error: { code?: string; message?: string }): boolean {
  const msg = (error.message || '').toLowerCase();
  return error.code === '42P01' || error.code === 'PGRST205' || msg.includes('schema cache');
}

function fail(error: { code?: string; message?: string }): never {
  if (missing(error)) throw new CalendarNotReadyError();
  throw error;
}

const COLUMNS =
  'id, owner_id, project_id, title, kind, event_date, start_time, end_time, notes, done, created_at, updated_at';

export async function listEvents(from: IsoDate, to: IsoDate): Promise<CalendarEvent[]> {
  const { data, error } = await fetchAllPages((a, b) =>
    supabase
      .from('calendar_events')
      .select(COLUMNS)
      .is('deleted_at', null)
      .gte('event_date', from)
      .lte('event_date', to)
      .order('event_date')
      .order('start_time', { nullsFirst: true })
      .order('id')
      .range(a, b),
  );
  if (error) fail(error);
  return (data || []) as CalendarEvent[];
}

export async function listProjectEvents(projectId: string): Promise<CalendarEvent[]> {
  const { data, error } = await supabase
    .from('calendar_events')
    .select(COLUMNS)
    .is('deleted_at', null)
    .eq('project_id', projectId)
    .order('event_date')
    .limit(100);
  if (error) {
    if (missing(error)) return [];
    throw error;
  }
  return (data || []) as CalendarEvent[];
}

function clean(input: CalendarEventInput) {
  return {
    title: input.title.trim(),
    kind: input.kind,
    event_date: input.event_date,
    start_time: input.start_time || null,
    end_time: input.end_time || null,
    project_id: input.project_id || null,
    notes: input.notes?.trim() || null,
  };
}

export async function createEvent(input: CalendarEventInput): Promise<CalendarEvent> {
  const msg = validateEvent(input);
  if (msg) throw new Error(msg);
  const { data, error } = await supabase.from('calendar_events').insert(clean(input)).select(COLUMNS).single();
  if (error) fail(error);
  return data as CalendarEvent;
}

export async function updateEvent(id: string, input: CalendarEventInput): Promise<CalendarEvent> {
  const msg = validateEvent(input);
  if (msg) throw new Error(msg);
  const { data, error } = await supabase
    .from('calendar_events')
    .update(clean(input))
    .eq('id', id)
    .select(COLUMNS)
    .single();
  if (error) fail(error);
  return data as CalendarEvent;
}

export async function setEventDone(id: string, done: boolean): Promise<void> {
  const { error } = await supabase.from('calendar_events').update({ done }).eq('id', id);
  if (error) fail(error);
}

/** Moves the event to trash (deleted_at); it can be restored from the archive. */
export async function trashEvent(id: string): Promise<void> {
  const { error } = await supabase
    .from('calendar_events')
    .update({ deleted_at: new Date().toISOString() })
    .eq('id', id);
  if (error) fail(error);
}
