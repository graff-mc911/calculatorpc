// Supabase (PostgREST) returns at most 1000 rows per request and silently drops the rest. Lists and
// totals that can grow past that read page by page here, and long id lists are split so the request
// URL stays short. Each page must use a stable order (add .order('id') as the last sort key).

export const PAGE_SIZE = 1000;
/** Safety stop: one screen never pulls more than this many rows. */
export const MAX_ROWS = 100_000;

type PageResult<T> = { data: T[] | null; error: unknown };

export async function fetchAllPages<T>(
  page: (from: number, to: number) => PromiseLike<PageResult<T>>,
  pageSize = PAGE_SIZE,
  maxRows = MAX_ROWS,
): Promise<{ data: T[]; error: unknown }> {
  const out: T[] = [];
  for (let from = 0; from < maxRows; from += pageSize) {
    const { data, error } = await page(from, from + pageSize - 1);
    if (error) return { data: out, error };
    const rows = data ?? [];
    out.push(...rows);
    if (rows.length < pageSize) break;
  }
  return { data: out, error: null };
}

/** Split ids for `.in(...)`: 150 UUIDs ≈ 5.6 KB of URL, well under proxy limits. */
export function chunk<T>(items: T[], size = 150): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** Run `.in()` queries per chunk (each one paged) and merge the rows. */
export async function fetchByIds<T>(
  ids: string[],
  page: (ids: string[], from: number, to: number) => PromiseLike<PageResult<T>>,
): Promise<{ data: T[]; error: unknown }> {
  const parts = await Promise.all(chunk(ids).map((part) => fetchAllPages<T>((f, t) => page(part, f, t))));
  const failed = parts.find((p) => p.error);
  return { data: parts.flatMap((p) => p.data), error: failed ? failed.error : null };
}
