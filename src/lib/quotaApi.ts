// The signed-in user's own monthly usage and limits: my_quota() from migration 20261209120000_plan_quotas.
// Limits come from app_config.plan_limits (owner-editable) plus extra packs; null limit = no quota.
import { supabase } from './supabase';

export type QuotaEntry = { used: number; limit: number | null };
export type MyQuota = {
  plan: string;
  ai_requests: QuotaEntry;
  receipt_scans: QuotaEntry;
  storage_bytes: QuotaEntry;
};

/** null when the migration is not applied yet (the page then simply hides the usage block). */
export async function fetchMyQuota(): Promise<MyQuota | null> {
  const { data, error } = await supabase.rpc('my_quota');
  if (error || !data || typeof data !== 'object') return null;
  return data as MyQuota;
}

export function isFull(e: QuotaEntry | undefined): boolean {
  return !!e && e.limit !== null && e.used >= e.limit;
}

export const STORAGE_FULL_MESSAGE = 'Сховище тарифу заповнене. Видаліть непотрібні файли або збільште обсяг.';

/** An upload refused by RLS: tell the user it is the storage quota only when it really is. */
export async function explainUploadError(err: { message?: string; statusCode?: string | number } | null | undefined): Promise<Error | null> {
  const msg = String(err?.message ?? '');
  if (!/row-level security|violates.*policy|Unauthorized/i.test(msg) && String(err?.statusCode) !== '403') return null;
  const q = await fetchMyQuota();
  return q && isFull(q.storage_bytes) ? new Error(STORAGE_FULL_MESSAGE) : null;
}
