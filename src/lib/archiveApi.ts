import { supabase } from './supabase';
import { PROJECT_FILES_BUCKET } from './projectFiles';
import { referencedStoredFiles, type BackupInput, type Row } from '../core/export/backupZip';
import { parseStorageUrl } from '../core/storage/storageUrl';

export type TrashKind = 'projects' | 'clients' | 'calendar_events' | 'project_files';

export const TRASH_KIND_LABEL: Record<TrashKind, string> = {
  projects: 'Об’єкт',
  clients: 'Клієнт',
  calendar_events: 'Подія',
  project_files: 'Файл',
};

export type TrashItem = { kind: TrashKind; id: string; label: string; deleted_at: string; storage_path?: string };

const LABEL_COLUMN: Record<TrashKind, string> = {
  projects: 'name',
  clients: 'name',
  calendar_events: 'title',
  project_files: 'original_name',
};

/** "column/table does not exist yet" — the archive migration is not applied. */
export function isSchemaMissing(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  const msg = (error.message || '').toLowerCase();
  return (
    ['42P01', '42703', 'PGRST204', 'PGRST205'].includes(error.code || '') ||
    msg.includes('schema cache') ||
    msg.includes('does not exist')
  );
}

/** Everything in the trash, newest first. Kinds whose table/column is missing are skipped. */
export async function listTrash(): Promise<{ items: TrashItem[]; unavailable: TrashKind[] }> {
  const kinds = Object.keys(LABEL_COLUMN) as TrashKind[];
  const results = await Promise.all(
    kinds.map(async (kind) => {
      const extra = kind === 'project_files' ? ', storage_path' : '';
      const { data, error } = await supabase
        .from(kind)
        .select(`id, ${LABEL_COLUMN[kind]}, deleted_at${extra}`)
        .not('deleted_at', 'is', null)
        .order('deleted_at', { ascending: false })
        .limit(200);
      if (error) {
        if (isSchemaMissing(error)) return { kind, rows: null };
        throw error;
      }
      return { kind, rows: (data || []) as unknown as Row[] };
    })
  );
  const items: TrashItem[] = [];
  const unavailable: TrashKind[] = [];
  for (const { kind, rows } of results) {
    if (!rows) {
      unavailable.push(kind);
      continue;
    }
    for (const r of rows) {
      items.push({
        kind,
        id: String(r.id),
        label: String(r[LABEL_COLUMN[kind]] ?? (r.storage_path as string | undefined)?.split('/').pop() ?? '—'),
        deleted_at: String(r.deleted_at),
        storage_path: r.storage_path as string | undefined,
      });
    }
  }
  items.sort((a, b) => b.deleted_at.localeCompare(a.deleted_at));
  return { items, unavailable };
}

export async function restoreItem(item: Pick<TrashItem, 'kind' | 'id'>): Promise<void> {
  const { error } = await supabase.from(item.kind).update({ deleted_at: null }).eq('id', item.id);
  if (error) throw error;
}

/** Permanent delete. For files, the stored object is removed first, then the record. */
export async function purgeItem(item: TrashItem): Promise<void> {
  if (item.kind === 'project_files' && item.storage_path) {
    const { error: sErr } = await supabase.storage.from(PROJECT_FILES_BUCKET).remove([item.storage_path]);
    if (sErr) throw sErr;
  }
  const { error } = await supabase.from(item.kind).delete().eq('id', item.id);
  if (error) throw error;
}

export type ActivityRow = {
  id: number;
  entity: string;
  entity_id: string | null;
  action: 'created' | 'updated' | 'trashed' | 'restored' | 'deleted';
  label: string | null;
  at: string;
};

export const ACTION_LABEL: Record<ActivityRow['action'], string> = {
  created: 'створено',
  updated: 'змінено',
  trashed: 'у кошик',
  restored: 'відновлено',
  deleted: 'видалено назавжди',
};

export const ENTITY_LABEL: Record<string, string> = {
  projects: 'Об’єкт',
  clients: 'Клієнт',
  invoices: 'Рахунок',
  calendar_events: 'Подія',
  project_files: 'Файл',
};

/** Activity history page; null when the history table does not exist yet. */
export async function listActivity(before?: number, limit = 50): Promise<ActivityRow[] | null> {
  let q = supabase
    .from('activity_log')
    .select('id, entity, entity_id, action, label, at')
    .order('id', { ascending: false })
    .limit(limit);
  if (before) q = q.lt('id', before);
  const { data, error } = await q;
  if (error) {
    if (isSchemaMissing(error)) return null;
    throw error;
  }
  return (data || []) as ActivityRow[];
}

/** Tables included in a full backup (all are RLS-protected: only the user's own rows come back). */
export const BACKUP_TABLES = [
  'company_profile',
  'clients',
  'projects',
  'project_work_items',
  'project_expenses',
  'project_prepayments',
  'project_status_history',
  'invoices',
  'invoice_payments',
  'receipts',
  'expense_documents',
  'expense_document_items',
  'calendar_events',
  'project_files',
  'activity_log',
  // GDPR art. 15/20: everything else stored about the person (Sites stage 8)
  'invoice_items',
  'subscriptions',
  'ai_usage',
  'usage_packs',
  'user_app_meta',
  'contact_threads',
  'contact_messages',
];

/**
 * Tables the app owner can also read for other people (support inbox, country stats). The export always
 * filters them to the person's own rows, so the owner's own export never contains other users' data.
 * contact_messages: messages of the person's own threads (including the support replies to them).
 */
export const BACKUP_OWN_FILTER: Record<string, string> = {
  subscriptions: 'user_id',
  ai_usage: 'owner_id',
  usage_packs: 'user_id',
  user_app_meta: 'user_id',
  contact_threads: 'user_id',
};

const MAX_FILES_BYTES = 200 * 1024 * 1024;

export async function collectBackup(opts: {
  includeFiles: boolean;
  onProgress?: (text: string) => void;
}): Promise<BackupInput> {
  const { data: sess } = await supabase.auth.getSession();
  const user = sess.session?.user;
  if (!user) throw new Error('NOT_AUTHENTICATED');
  const tables: Record<string, Row[]> = {};
  const missing: BackupInput['missing'] = [];
  for (const t of BACKUP_TABLES) {
    opts.onProgress?.(`Таблиця ${t}…`);
    const rows: Row[] = [];
    // page through in chunks of 1000 (PostgREST default max)
    for (let from = 0; ; from += 1000) {
      let q = supabase.from(t).select('*');
      if (BACKUP_OWN_FILTER[t]) q = q.eq(BACKUP_OWN_FILTER[t], user.id);
      if (t === 'contact_messages') q = q.in('thread_id', (tables.contact_threads || []).map((r) => String(r.id)).concat('00000000-0000-0000-0000-000000000000'));
      const { data, error } = await q.range(from, from + 999);
      if (error) {
        missing.push({ table: t, reason: isSchemaMissing(error) ? 'not_created' : error.message });
        break;
      }
      rows.push(...((data || []) as Row[]));
      if (!data || data.length < 1000) {
        tables[t] = rows;
        break;
      }
    }
  }

  const files: BackupInput['files'] = [];
  const skippedFiles: BackupInput['skippedFiles'] = [];
  if (opts.includeFiles && tables.project_files) {
    const projectName = new Map((tables.projects || []).map((p) => [String(p.id), String(p.name ?? p.id)]));
    let total = 0;
    const live = tables.project_files.filter((f) => !f.deleted_at);
    for (let i = 0; i < live.length; i += 1) {
      const f = live[i];
      const name = String(f.original_name || String(f.storage_path).split('/').pop());
      const size = Number(f.size_bytes) || 0;
      if (total + size > MAX_FILES_BYTES) {
        skippedFiles.push({ name, reason: 'size_limit_200mb' });
        continue;
      }
      opts.onProgress?.(`Файл ${i + 1} з ${live.length}…`);
      const { data, error } = await supabase.storage.from(PROJECT_FILES_BUCKET).download(String(f.storage_path));
      if (error || !data) {
        skippedFiles.push({ name, reason: error?.message || 'download_failed' });
        continue;
      }
      total += data.size;
      const folder = f.project_id ? projectName.get(String(f.project_id)) ?? 'object' : 'other';
      files.push({ path: `${folder}/${f.category}/${name}`, data: new Uint8Array(await data.arrayBuffer()) });
    }
  }
  if (opts.includeFiles) {
    // Originals referenced by URL: scanned receipts, uploaded/generated invoice PDFs, logos.
    let total = files.reduce((s, f) => s + f.data.length, 0);
    const refs = referencedStoredFiles(tables, (u) => parseStorageUrl(u, import.meta.env.VITE_SUPABASE_URL), user.id);
    for (let i = 0; i < refs.length; i += 1) {
      const r = refs[i];
      opts.onProgress?.(`Документ ${i + 1} з ${refs.length}…`);
      const { data, error } = await supabase.storage.from(r.bucket).download(r.path);
      if (error || !data) {
        skippedFiles.push({ name: `${r.bucket}/${r.name}`, reason: error?.message || 'download_failed' });
        continue;
      }
      if (total + data.size > MAX_FILES_BYTES) {
        skippedFiles.push({ name: `${r.bucket}/${r.name}`, reason: 'size_limit_200mb' });
        continue;
      }
      total += data.size;
      files.push({ path: `documents/${r.bucket}/${r.path.split('/').slice(1).join('/')}`, data: new Uint8Array(await data.arrayBuffer()) });
    }
  }
  return { exportedAt: new Date().toISOString(), userEmail: user.email, tables, missing, files, skippedFiles };
}
