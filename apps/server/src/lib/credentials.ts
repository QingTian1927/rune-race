import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto'

/**
 * Account password hashing (scrypt). Asynchronous on purpose: the game loop ticks every second
 * and a synchronous hash would stall every running match.
 * Stored form: scrypt$N$r$p$<salt b64>$<hash b64>, so the cost can be raised later without breaking old hashes.
 */
const N = 32768
const R = 8
const P = 1
const KEY_LENGTH = 64
const MAX_MEMORY_BYTES = 128 * 1024 * 1024
/** Upper bounds when reading parameters back from storage. */
const MAX_STORED_N = 1 << 20
const MAX_STORED_R = 32
const MAX_STORED_P = 16

export const PASSWORD_MIN_LENGTH = 8
export const PASSWORD_MAX_LENGTH = 128

function deriveKey(password: string, salt: Buffer, n: number, r: number, p: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(
      password.normalize('NFKC'),
      salt,
      KEY_LENGTH,
      { N: n, r, p, maxmem: MAX_MEMORY_BYTES },
      (error, key) => (error ? reject(error) : resolve(key)),
    )
  })
}

export async function hashAccountPassword(password: string): Promise<string> {
  const salt = randomBytes(16)
  const key = await deriveKey(password, salt, N, R, P)
  return ['scrypt', N, R, P, salt.toString('base64'), key.toString('base64')].join('$')
}

export async function verifyAccountPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split('$')
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false
  const n = Number(parts[1])
  const r = Number(parts[2])
  const p = Number(parts[3])
  if (!Number.isInteger(n) || !Number.isInteger(r) || !Number.isInteger(p)) return false
  if (n < 2 || n > MAX_STORED_N || r < 1 || r > MAX_STORED_R || p < 1 || p > MAX_STORED_P) return false

  const salt = Buffer.from(parts[4], 'base64')
  const expected = Buffer.from(parts[5], 'base64')
  if (salt.length === 0 || expected.length === 0) return false

  try {
    const actual = await deriveKey(password, salt, n, r, p)
    // timingSafeEqual throws on different lengths, so compare lengths first.
    return actual.length === expected.length && timingSafeEqual(actual, expected)
  } catch {
    return false
  }
}

let dummyHash: Promise<string> | null = null

/**
 * Burns the same CPU as a real check so an unknown username is not distinguishable from a wrong
 * password by response time.
 */
export async function verifyAgainstDummy(password: string): Promise<false> {
  dummyHash ??= hashAccountPassword(randomBytes(16).toString('hex'))
  await verifyAccountPassword(password, await dummyHash)
  return false
}
