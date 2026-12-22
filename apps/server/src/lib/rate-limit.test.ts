import { describe, expect, it } from 'vitest'
import { createRateLimiter } from './rate-limit'

describe('createRateLimiter', () => {
  it('allows up to max hits per window, then blocks until the window passes', () => {
    const limiter = createRateLimiter({ max: 2, windowMs: 1000 })
    expect(limiter.allow('ip', 0)).toBe(true)
    expect(limiter.allow('ip', 10)).toBe(true)
    expect(limiter.allow('ip', 20)).toBe(false)
    expect(limiter.retryAfterSeconds('ip', 20)).toBe(1)
    expect(limiter.allow('other', 20)).toBe(true)
    expect(limiter.allow('ip', 1000)).toBe(true)
    expect(limiter.retryAfterSeconds('ip', 1000)).toBe(0)
  })
})
