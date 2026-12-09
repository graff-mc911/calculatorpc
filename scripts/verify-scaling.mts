// Sites stage 7: paging helpers (src/lib/paginate.ts) never lose rows past PostgREST's 1000-row cap.
import { MAX_ROWS, chunk, fetchAllPages, fetchByIds } from '../src/lib/paginate.ts';
import { MAX_RETRIES, retryDelayMs, shouldRetry } from '../src/features/ai/retry.ts';

let failed = 0;
let passed = 0;
const ok = (c: boolean, m: string) => (c ? passed++ : (failed++, console.error(`FAIL: ${m}`)));

// fake PostgREST: returns at most 1000 rows per request, like Supabase's max-rows
const table = Array.from({ length: 2_345 }, (_, i) => ({ id: i }));
let requests = 0;
const server = (rows: { id: number }[]) => (from: number, to: number) => {
  requests += 1;
  const end = Math.min(to, from + 999);
  return Promise.resolve({ data: rows.slice(from, end + 1), error: null });
};

{
  requests = 0;
  const { data, error } = await fetchAllPages(server(table));
  ok(!error && data.length === 2_345, 'all 2 345 rows read (a single request would return 1 000)');
  ok(new Set(data.map((r) => r.id)).size === 2_345, 'no duplicates across pages');
  ok(requests === 3, 'three requests of ≤ 1 000 rows');
}
{
  requests = 0;
  const { data } = await fetchAllPages(server(table.slice(0, 1000)));
  ok(data.length === 1000 && requests === 2, 'exactly 1 000 rows → one extra empty request, then stop');
}
{
  requests = 0;
  const { data } = await fetchAllPages(server([]));
  ok(data.length === 0 && requests === 1, 'empty table → one request');
}
{
  let n = 0;
  const { data, error } = await fetchAllPages((from, to) => {
    n += 1;
    return Promise.resolve(n === 2 ? { data: null, error: { message: 'boom' } } : { data: table.slice(from, to + 1), error: null });
  });
  ok(Boolean(error) && data.length === 1000, 'error on page 2 is returned, not swallowed');
}
{
  const endless = (from: number, to: number) => Promise.resolve({ data: Array.from({ length: to - from + 1 }, (_, i) => ({ id: from + i })), error: null });
  const { data } = await fetchAllPages(endless);
  ok(data.length === MAX_ROWS, `safety stop at ${MAX_ROWS} rows`);
}
{
  const ids = Array.from({ length: 1_000 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`);
  const parts = chunk(ids);
  ok(parts.length === 7 && parts.flat().length === 1_000, '1 000 ids → 7 chunks of ≤ 150');
  ok(Math.max(...parts.map((p) => `project_id=in.(${p.join(',')})`.length)) < 6_000, 'each .in() URL part < 6 KB');
  const seen: string[] = [];
  const { data } = await fetchByIds(ids, (part, from, to) => {
    seen.push(...part);
    return Promise.resolve({ data: from === 0 ? part.map((id) => ({ id })) : [], error: null });
  });
  ok(data.length === 1_000 && new Set(seen).size === 1_000, 'fetchByIds merges every chunk');
}

// automatic retry policy for AI calls
ok(shouldRetry('busy', 0) && shouldRetry('ai_unavailable', 1), 'busy / upstream 5xx are retried');
ok(!shouldRetry('busy', MAX_RETRIES), `at most ${MAX_RETRIES} retries`);
ok(['ai_timeout', 'quota_ai', 'rate_minute', 'global_budget', 'budget', 'invalid_ai_output', 'no_subscription'].every((c) => !shouldRetry(c, 0)), 'timeouts, limits and bad input are never retried (no double billing)');
ok(retryDelayMs(0, () => 0) === 750 && retryDelayMs(0, () => 1) === 1250 && retryDelayMs(1, () => 0.5) === 3000, 'backoff ~1 s then ~3 s with ±25 % jitter');

console.log(`verify-scaling: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
