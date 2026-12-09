// Automatic retry for AI calls when the service is momentarily overloaded. Only answers that mean
// "nothing was done, try again" are retried: busy (no free slot) and ai_unavailable (OpenAI 5xx).
// Timeouts are not retried (the model may have run and been billed), nor any 4xx (limits, bad input).
export const RETRYABLE = new Set(['busy', 'ai_unavailable']);
export const MAX_RETRIES = 2;

export function shouldRetry(code: string, attempt: number): boolean {
  return RETRYABLE.has(code) && attempt < MAX_RETRIES;
}

/** Exponential backoff with jitter: ~1 s, ~3 s (spreads retries of many clients over time). */
export function retryDelayMs(attempt: number, random: () => number = Math.random): number {
  const base = attempt === 0 ? 1000 : 3000;
  return Math.round(base * (0.75 + random() * 0.5));
}
