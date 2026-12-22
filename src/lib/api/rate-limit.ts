import "server-only";

/**
 * Fixed-window, in-memory rate limiter. Per instance only; use a shared store
 * (e.g. Upstash/Redis) when running many serverless instances.
 */
const buckets = new Map<string, { count: number; reset: number }>();

function clientKey(request: Request) {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || request.headers.get("x-real-ip") || "local";
}

/** Returns seconds until retry when over the limit, otherwise null. */
export function rateLimit(request: Request, scope: string, { limit, windowMs }: { limit: number; windowMs: number }): number | null {
  const key = `${scope}:${clientKey(request)}`;
  const now = Date.now();
  const bucket = buckets.get(key);
  if (!bucket || bucket.reset <= now) {
    buckets.set(key, { count: 1, reset: now + windowMs });
    if (buckets.size > 5000) for (const [k, b] of buckets) if (b.reset <= now) buckets.delete(k);
    return null;
  }
  bucket.count++;
  return bucket.count > limit ? Math.ceil((bucket.reset - now) / 1000) : null;
}
