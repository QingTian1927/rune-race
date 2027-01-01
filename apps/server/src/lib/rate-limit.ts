export type RateLimiter = {
  /** Records a hit; returns false when `key` is over the limit for the current window. */
  allow: (key: string, nowMs?: number) => boolean
  /** Seconds until `key` may try again (0 when it is not limited). */
  retryAfterSeconds: (key: string, nowMs?: number) => number
}

/** Fixed-window in-memory limiter. Expired windows are pruned so the map cannot grow without bound. */
export function createRateLimiter(options: { max: number; windowMs: number }): RateLimiter {
  const windows = new Map<string, { startedAt: number; count: number }>()
  const MAX_TRACKED_KEYS = 10_000

  function prune(nowMs: number): void {
    for (const [key, entry] of windows) {
      if (nowMs - entry.startedAt >= options.windowMs) windows.delete(key)
    }
  }

  return {
    allow(key, nowMs = Date.now()) {
      if (windows.size >= MAX_TRACKED_KEYS) prune(nowMs)
      const entry = windows.get(key)
      if (!entry || nowMs - entry.startedAt >= options.windowMs) {
        windows.set(key, { startedAt: nowMs, count: 1 })
        return true
      }
      entry.count += 1
      return entry.count <= options.max
    },
    retryAfterSeconds(key, nowMs = Date.now()) {
      const entry = windows.get(key)
      if (!entry || entry.count <= options.max) return 0
      return Math.max(1, Math.ceil((entry.startedAt + options.windowMs - nowMs) / 1000))
    },
  }
}
