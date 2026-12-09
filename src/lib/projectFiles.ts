import { fetchAllPages } from './paginate';
import { explainUploadError } from './quotaApi';
import { supabase } from './supabase';

export const PROJECT_FILES_BUCKET = 'project-files';
const SIGNED_URL_TTL_S = 600;
const MAX_BYTES = 20 * 1024 * 1024;
const ALLOWED = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'image/svg+xml', 'application/pdf', 'text/csv',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.ms-excel', 'application/zip'];

export type FileCategory =
  | 'photo' | 'photo_before' | 'photo_after' | 'photo_annotated' | 'drawing' | 'receipt' | 'invoice'
  | 'contract' | 'estimate' | 'act' | 'warranty' | 'report' | 'other';

export type ProjectFile = {
  id: string;
  owner_id: string;
  project_id: string | null;
  category: FileCategory;
  storage_path: string;
  original_name: string | null;
  mime_type: string;
  size_bytes: number;
  derived_from: string | null;
  note: string | null;
  document_date: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
};

export class StorageNotReadyError extends Error {
  constructor() {
    super('Приватне сховище ще не налаштовано (потрібна міграція project_files)');
  }
}

export function validateUpload(blob: Blob): string | null {
  if (!ALLOWED.includes(blob.type)) return 'Непідтримуваний тип файлу';
  if (blob.size <= 0) return 'Порожній файл';
  if (blob.size > MAX_BYTES) return 'Файл більший за 20 МБ';
  return null;
}

export function dataUrlToBlob(dataUrl: string): Blob {
  const [head, b64] = dataUrl.split(',');
  const mime = head.match(/data:([^;]+)/)?.[1] || 'application/octet-stream';
  const bin = atob(b64);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return new Blob([arr], { type: mime });
}

const EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf', 'image/svg+xml': 'svg', 'text/csv': 'csv' };

function isMissing(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false;
  return err.code === '42P01' || err.code === 'PGRST205' || /bucket not found|does not exist/i.test(err.message || '');
}

/** Upload to the private bucket under {uid}/{project|general}/… and register in project_files. */
export async function uploadProjectFile(input: {
  blob: Blob;
  projectId: string | null;
  category: FileCategory;
  originalName?: string;
  derivedFrom?: string | null;
  note?: string;
}): Promise<ProjectFile> {
  const bad = validateUpload(input.blob);
  if (bad) throw new Error(bad);
  const { data: s } = await supabase.auth.getSession();
  const uid = s.session?.user.id;
  if (!uid) throw new Error('Потрібно увійти');
  const ext = EXT[input.blob.type] || 'bin';
  const path = `${uid}/${input.projectId || 'general'}/${input.category}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const up = await supabase.storage.from(PROJECT_FILES_BUCKET).upload(path, input.blob, { contentType: input.blob.type, upsert: false });
  if (up.error) {
    if (isMissing(up.error as { message?: string })) throw new StorageNotReadyError();
    throw (await explainUploadError(up.error as { message?: string; statusCode?: string })) ?? up.error;
  }
  const { data, error } = await supabase
    .from('project_files')
    .insert({
      project_id: input.projectId,
      category: input.category,
      storage_path: path,
      original_name: input.originalName?.slice(0, 255) || null,
      mime_type: input.blob.type,
      size_bytes: input.blob.size,
      derived_from: input.derivedFrom || null,
      note: input.note?.slice(0, 2000) || null,
    })
    .select('*')
    .single();
  if (error) {
    await supabase.storage.from(PROJECT_FILES_BUCKET).remove([path]); // no orphan objects
    if (isMissing(error)) throw new StorageNotReadyError();
    throw error;
  }
  return data as ProjectFile;
}

export async function listProjectFiles(opts: { projectId?: string | null; trash?: boolean } = {}): Promise<ProjectFile[]> {
  const { data, error } = await fetchAllPages((from, to) => {
    let q = supabase.from('project_files').select('*');
    if (opts.projectId) q = q.eq('project_id', opts.projectId);
    q = opts.trash ? q.not('deleted_at', 'is', null) : q.is('deleted_at', null);
    return q.order('created_at', { ascending: false }).order('id').range(from, to);
  });
  if (error) {
    if (isMissing(error)) throw new StorageNotReadyError();
    throw error;
  }
  return (data || []) as ProjectFile[];
}

/** Short-lived signed URL (10 min). Files are never public. */
export async function signedUrl(path: string): Promise<string> {
  const { data, error } = await supabase.storage.from(PROJECT_FILES_BUCKET).createSignedUrl(path, SIGNED_URL_TTL_S);
  if (error || !data) throw error || new Error('no url');
  return data.signedUrl;
}

export async function moveToTrash(id: string) {
  const { error } = await supabase.from('project_files').update({ deleted_at: new Date().toISOString() }).eq('id', id);
  if (error) throw error;
}

export async function restoreFromTrash(id: string) {
  const { error } = await supabase.from('project_files').update({ deleted_at: null }).eq('id', id);
  if (error) throw error;
}
