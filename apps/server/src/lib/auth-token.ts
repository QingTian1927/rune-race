import { createHmac, timingSafeEqual } from 'node:crypto'

/**
 * Bearer token: base64url(JSON payload) + "." + base64url(HMAC-SHA256).
 *
 * Guest tokens carry no expiry: a guest has no password, so an expired token would make that
 * guest's coins and items unreachable forever. Registered users can always log in again, so
 * their tokens expire.
 */
const TOKEN_VERSION = 1
export const REGISTERED_TOKEN_TTL_SECONDS = 30 * 24 * 60 * 60

export type TokenClaims = {
  /** User id. */
  sub: string
  /** Issued-at, seconds since epoch. */
  iat: number
  /** Expiry, seconds since epoch; absent for guests. */
  exp?: number
}

function base64url(input: Buffer): string {
  return input.toString('base64url')
}

function sign(body: string, secret: string): Buffer {
  return createHmac('sha256', secret).update(body).digest()
}

export function signToken(
  user: { id: string; isAnon: boolean },
  secret: string,
  nowMs: number = Date.now(),
): string {
  const iat = Math.floor(nowMs / 1000)
  const payload = {
    v: TOKEN_VERSION,
    sub: user.id,
    iat,
    ...(user.isAnon ? {} : { exp: iat + REGISTERED_TOKEN_TTL_SECONDS }),
  }
  const body = base64url(Buffer.from(JSON.stringify(payload), 'utf8'))
  return `${body}.${base64url(sign(body, secret))}`
}

/** Returns the claims of a well-formed, correctly signed, unexpired token; otherwise null. */
export function verifyToken(token: string, secret: string, nowMs: number = Date.now()): TokenClaims | null {
  const parts = token.split('.')
  if (parts.length !== 2) return null
  const [body, signature] = parts

  const expected = sign(body, secret)
  const actual = Buffer.from(signature, 'base64url')
  // timingSafeEqual throws on different lengths, so compare lengths first.
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null

  let payload: unknown
  try {
    payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'))
  } catch {
    return null
  }
  if (typeof payload !== 'object' || payload === null) return null
  const claims = payload as Record<string, unknown>
  if (claims.v !== TOKEN_VERSION) return null
  if (typeof claims.sub !== 'string' || !claims.sub) return null
  if (typeof claims.iat !== 'number') return null
  if (claims.exp !== undefined) {
    if (typeof claims.exp !== 'number') return null
    if (claims.exp * 1000 <= nowMs) return null
  }

  return {
    sub: claims.sub,
    iat: claims.iat,
    ...(typeof claims.exp === 'number' ? { exp: claims.exp } : {}),
  }
}
