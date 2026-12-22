import { describe, expect, it } from 'vitest'
import { SqliteStorage } from '../storage'
import { verifyAccountPassword } from './credentials'
import { resetPassword } from './reset-password'

const ALICE = '11111111-1111-4111-8111-111111111111'

function setup() {
  const storage = new SqliteStorage(':memory:')
  storage.registerAccount({ id: ALICE, username: 'Alice', passwordHash: 'old-hash', displayName: 'A' })
  return storage
}

describe('resetPassword', () => {
  it('replaces the stored hash with one for the new password (username is case-insensitive)', async () => {
    const storage = setup()
    const result = await resetPassword(storage, ' alice ', 'brand-new-pass')
    expect(result).toEqual({ ok: true, username: 'Alice' })

    const stored = storage.findCredentials('Alice')!.passwordHash
    expect(stored).not.toBe('old-hash')
    expect(await verifyAccountPassword('brand-new-pass', stored)).toBe(true)
    expect(await verifyAccountPassword('old-password', stored)).toBe(false)
  })

  it('rejects unknown users and guests without touching anything', async () => {
    const storage = setup()
    storage.upsertUser({ id: '22222222-2222-4222-8222-222222222222', isAnon: true, displayName: 'Guest' })
    expect(await resetPassword(storage, 'nobody', 'brand-new-pass')).toEqual({ ok: false, reason: 'unknown_user' })
    expect(await resetPassword(storage, 'guest', 'brand-new-pass')).toEqual({ ok: false, reason: 'unknown_user' })
    expect(storage.findCredentials('alice')?.passwordHash).toBe('old-hash')
  })

  it('enforces the same password length rules as registration', async () => {
    const storage = setup()
    expect(await resetPassword(storage, 'alice', 'short')).toEqual({ ok: false, reason: 'invalid_password' })
    expect(await resetPassword(storage, 'alice', 'x'.repeat(129))).toEqual({ ok: false, reason: 'invalid_password' })
    expect(storage.findCredentials('alice')?.passwordHash).toBe('old-hash')
  })
})
