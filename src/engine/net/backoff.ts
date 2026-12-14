/** First retry comes quickly: a dropped socket is usually back within a fraction of a second. */
export const BACKOFF_BASE_MS = 250;
/** Longest wait between attempts. */
export const BACKOFF_CAP_MS = 10_000;

/**
 * Delay before reconnect attempt number `attempt` (0 = the first retry): exponential with
 * "equal jitter" — half of the exponential step is fixed, half is random — so that a server
 * restart does not bring every client back in the same instant.
 *
 *   attempt 0 → 125–250 ms, 1 → 250–500 ms, 2 → 0.5–1 s, 3 → 1–2 s, 4 → 2–4 s, 5 → 4–8 s, 6+ → 5–10 s
 *
 * `random` is a number in [0, 1).
 */
export function backoffDelay(attempt: number, random: number): number {
  const step = Math.min(BACKOFF_CAP_MS, BACKOFF_BASE_MS * 2 ** Math.min(Math.max(0, attempt), 30));
  return step / 2 + (step / 2) * Math.min(Math.max(random, 0), 1);
}
