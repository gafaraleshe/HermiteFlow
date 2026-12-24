/**
 * Best-effort, in-memory rate limit. Serverless instances don't share memory,
 * so this slows someone hammering one instance; it is not a hard guarantee.
 */
export function createThrottle({
  max,
  windowMs,
}: {
  max: number;
  windowMs: number;
}) {
  const hits = new Map<string, number[]>();
  /** Counts this attempt; true when the caller is over the limit. */
  return (key: string, now = Date.now()): boolean => {
    const recent = (hits.get(key) ?? []).filter(t => now - t < windowMs);
    const over = recent.length >= max;
    if (!over) recent.push(now);
    hits.set(key, recent);
    if (hits.size > 5000) hits.delete(hits.keys().next().value as string);
    return over;
  };
}
