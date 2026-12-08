/** Object (project) workflow statuses. Pure module — no React, no Supabase. */

export const OBJECT_STATUSES = [
  'new',
  'awaiting_approval',
  'planned',
  'in_progress',
  'paused',
  'completed',
  'paid',
  'archived',
] as const;

export type ObjectStatus = (typeof OBJECT_STATUSES)[number];

/** Values that may come from the database: the 8 statuses plus the legacy 'draft'. */
export type StoredObjectStatus = ObjectStatus | 'draft';

export type StatusTone = 'draft' | 'active' | 'wait' | 'paid' | 'overdue' | 'muted';

export const STATUS_LABEL_UK: Record<ObjectStatus, string> = {
  new: 'Нове',
  awaiting_approval: 'Очікує погодження',
  planned: 'Заплановано',
  in_progress: 'В роботі',
  paused: 'Призупинено',
  completed: 'Завершено',
  paid: 'Оплачено',
  archived: 'Архів',
};

const TONE: Record<ObjectStatus, StatusTone> = {
  new: 'draft',
  awaiting_approval: 'wait',
  planned: 'wait',
  in_progress: 'active',
  paused: 'overdue',
  completed: 'wait',
  paid: 'paid',
  archived: 'muted',
};

/** Map any stored value to one of the 8 statuses ('draft' and unknown → 'new'). */
export function normalizeStatus(value: string | null | undefined): ObjectStatus {
  if (value && (OBJECT_STATUSES as readonly string[]).includes(value)) return value as ObjectStatus;
  return 'new';
}

export function statusLabel(value: string | null | undefined): string {
  return STATUS_LABEL_UK[normalizeStatus(value)];
}

export function statusTone(value: string | null | undefined): StatusTone {
  return TONE[normalizeStatus(value)];
}

/** Statuses counted as "active work" on Home and the Objects list. */
export const ACTIVE_STATUSES: readonly ObjectStatus[] = [
  'new',
  'awaiting_approval',
  'planned',
  'in_progress',
  'paused',
];

export function isActiveStatus(value: string | null | undefined): boolean {
  return ACTIVE_STATUSES.includes(normalizeStatus(value));
}

/** Filter groups for the Objects list chips. */
export type StatusFilter = 'all' | 'active' | 'completed' | 'paid' | 'archived';

export function matchesFilter(value: string | null | undefined, filter: StatusFilter): boolean {
  const s = normalizeStatus(value);
  if (filter === 'all') return s !== 'archived';
  if (filter === 'active') return isActiveStatus(s);
  return s === filter;
}

/**
 * Status values the database accepts before migration 20261208120000 is applied.
 * Used to fall back gracefully when the new statuses are rejected (check_violation).
 */
export function legacyStatusFor(value: ObjectStatus): 'draft' | 'in_progress' | 'completed' | 'paid' | null {
  if (value === 'in_progress' || value === 'completed' || value === 'paid') return value;
  if (value === 'new') return 'draft';
  return null;
}
