import { describe, expect, it } from 'vitest'
import { createHmac } from 'node:crypto'
import { REGISTERED_TOKEN_TTL_SECONDS, signToken, verifyToken } from './auth-token'

const SECRET = 'a'.repeat(40)
const NOW = Date.UTC(2026, 0, 1)

describe('access tokens', () => {
  it('round-trips a registered token and expires it after the TTL', () => {
    const token = signToken({ id: 'u1', isAnon: false }, SECRET, NOW)
    expect(verifyToken(token, SECRET, NOW + 1000)).toMatchObject({ sub: 'u1' })
    const justBefore = NOW + (REGISTERED_TOKEN_TTL_SECONDS - 1) * 1000
    expect(verifyToken(token, SECRET, justBefore)).not.toBeNull()
    const atExpiry = NOW + REGISTERED_TOKEN_TTL_SECONDS * 1000
    expect(verifyToken(token, SECRET, atExpiry)).toBeNull()
  })

  it('never expires a guest token (a guest has no password to get a new one)', () => {
    const token = signToken({ id: 'guest', isAnon: true }, SECRET, NOW)
    const tenYearsLater = NOW + 10 * 365 * 24 * 3600 * 1000
    expect(verifyToken(token, SECRET, tenYearsLater)).toMatchObject({ sub: 'guest' })
  })

  it('rejects a token signed with another secret', () => {
    const token = signToken({ id: 'u1', isAnon: false }, SECRET, NOW)
    expect(verifyToken(token, 'b'.repeat(40), NOW)).toBeNull()
  })

  it('rejects tampered payloads and signatures', () => {
    const token = signToken({ id: 'u1', isAnon: false }, SECRET, NOW)
    const [body, signature] = token.split('.')
    const forgedBody = Buffer.from(
      JSON.stringify({ v: 1, sub: 'admin', iat: 1, exp: 9_999_999_999 }),
    ).toString('base64url')
    expect(verifyToken(`${forgedBody}.${signature}`, SECRET, NOW)).toBeNull()
    expect(verifyToken(`${body}.${signature.slice(0, -2)}AA`, SECRET, NOW)).toBeNull()
  })

  it('does not throw on malformed input of any length', () => {
    for (const bad of ['', 'x', 'a.b', 'a.b.c', '.', 'a.', '.b', 'ä.ö', 'x'.repeat(5000)]) {
      expect(verifyToken(bad, SECRET, NOW)).toBeNull()
    }
  })

  it('rejects unknown versions and payloads without a subject', () => {
    const forge = (payload: object) => {
      const body = Buffer.from(JSON.stringify(payload)).toString('base64url')
      const sig = createHmac('sha256', SECRET).update(body).digest('base64url')
      return `${body}.${sig}`
    }
    expect(verifyToken(forge({ v: 2, sub: 'u1', iat: 1 }), SECRET, NOW)).toBeNull()
    expect(verifyToken(forge({ v: 1, iat: 1 }), SECRET, NOW)).toBeNull()
    expect(verifyToken(forge({ v: 1, sub: 'u1', iat: 1, exp: 'soon' }), SECRET, NOW)).toBeNull()
    expect(verifyToken(forge({ v: 1, sub: 'u1', iat: 1 }), SECRET, NOW)).toMatchObject({ sub: 'u1' })
  })
})
