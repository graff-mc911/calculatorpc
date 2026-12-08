import { useEffect, useState } from 'react';
import { supabase } from './supabase';
import { isPrivateBucket, parseStorageUrl } from '../core/storage/storageUrl';

const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL as string | undefined) || '';
const cache = new Map<string, { url: string; until: number }>();

/**
 * Turn a stored file URL into one the browser can open now.
 * Our own private-bucket objects → signed URL (default 10 min, owner-only by storage RLS).
 * Anything else (data:, blob:, other hosts, public logos) is returned unchanged.
 * If signing fails (e.g. no session) the original URL is returned — it still works while the
 * bucket is public, and fails closed once it is private.
 */
export async function signedFileUrl(url: string, ttlSeconds = 600): Promise<string> {
  const ref = parseStorageUrl(url, SUPABASE_URL || undefined);
  if (!ref || !isPrivateBucket(ref.bucket)) return url;
  const key = `${ref.bucket}/${ref.path}`;
  const hit = cache.get(key);
  if (hit && hit.until > Date.now() + 30_000) return hit.url;
  const { data, error } = await supabase.storage.from(ref.bucket).createSignedUrl(ref.path, ttlSeconds);
  if (error || !data?.signedUrl) return url;
  cache.set(key, { url: data.signedUrl, until: Date.now() + ttlSeconds * 1000 });
  return data.signedUrl;
}

/** React: `null` while the signed URL is being created, then the URL to use in src/href. */
export function useSignedUrl(url: string | null | undefined): string | null {
  const [resolved, setResolved] = useState<{ from: string; to: string } | null>(null);
  useEffect(() => {
    if (!url) return;
    let alive = true;
    signedFileUrl(url).then((to) => {
      if (alive) setResolved({ from: url, to });
    });
    return () => {
      alive = false;
    };
  }, [url]);
  if (!url) return null;
  return resolved && resolved.from === url ? resolved.to : null;
}

/** Open a stored file in a new tab without the popup blocker eating it (tab opens synchronously). */
export async function openStoredFile(url: string): Promise<void> {
  const tab = window.open('about:blank', '_blank');
  const target = await signedFileUrl(url);
  if (tab) {
    tab.opener = null;
    tab.location.href = target;
  } else {
    window.location.href = target;
  }
}
