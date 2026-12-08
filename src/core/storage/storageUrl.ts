/**
 * Supabase Storage URLs → { bucket, path }.
 *
 * Older rows store a *public* URL (`/storage/v1/object/public/<bucket>/<path>`). Once the bucket is
 * private that URL stops working, so the app turns it into a short-lived signed URL before showing
 * or downloading the file. Pure: no network, unit-tested in scripts/verify-security.ts.
 */
export const PRIVATE_FILE_BUCKETS = ['scanned-documents', 'uploaded-invoices', 'invoice-pdfs', 'project-files'] as const;
export type PrivateFileBucket = (typeof PRIVATE_FILE_BUCKETS)[number];

export type StorageRef = { bucket: string; path: string };

const OBJECT_RE = /\/storage\/v1\/object\/(?:public|sign|authenticated)\/([^/?#]+)\/([^?#]+)/;

export function parseStorageUrl(url: string | null | undefined, supabaseUrl?: string): StorageRef | null {
  if (!url || typeof url !== 'string') return null;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (supabaseUrl) {
    try {
      if (u.host !== new URL(supabaseUrl).host) return null;
    } catch {
      return null;
    }
  }
  const m = OBJECT_RE.exec(u.pathname);
  if (!m) return null;
  let path: string;
  try {
    path = decodeURIComponent(m[2]);
  } catch {
    return null;
  }
  if (!path || path.split('/').some((seg) => seg === '..' || seg === '')) return null;
  return { bucket: decodeURIComponent(m[1]), path };
}

export function isPrivateBucket(bucket: string): bucket is PrivateFileBucket {
  return (PRIVATE_FILE_BUCKETS as readonly string[]).includes(bucket);
}

/** The owner folder rule used by every storage policy: first path segment = user id. */
export function ownerFolderOf(path: string): string | null {
  const first = path.split('/')[0];
  return /^[0-9a-f-]{36}$/i.test(first) ? first.toLowerCase() : null;
}
