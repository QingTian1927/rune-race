import { describe, expect, it } from 'vitest'
import { hashAccountPassword, verifyAccountPassword, verifyAgainstDummy } from './credentials'

describe('account passwords', () => {
  it('verifies the right password and rejects others', async () => {
    const hash = await hashAccountPassword('correct horse battery')
    expect(hash.startsWith('scrypt$')).toBe(true)
    expect(await verifyAccountPassword('correct horse battery', hash)).toBe(true)
    expect(await verifyAccountPassword('correct horse batterz', hash)).toBe(false)
    expect(await verifyAccountPassword('', hash)).toBe(false)
  })

  it('salts every hash', async () => {
    const [a, b] = await Promise.all([hashAccountPassword('same-password'), hashAccountPassword('same-password')])
    expect(a).not.toBe(b)
  })

  it('treats equivalent unicode forms as the same password', async () => {
    const hash = await hashAccountPassword('café-password')
    expect(await verifyAccountPassword('café-password', hash)).toBe(true)
  })

  it('returns false (never throws) for malformed or hostile stored hashes', async () => {
    for (const stored of [
      '',
      'plain',
      'scrypt$1$2$3',
      'scrypt$x$8$1$AAAA$AAAA',
      'scrypt$32768$8$1$$',
      'scrypt$999999999$8$1$AAAA$AAAA',
      'bcrypt$32768$8$1$AAAA$AAAA',
    ]) {
      expect(await verifyAccountPassword('whatever', stored)).toBe(false)
    }
  })

  it('verifyAgainstDummy always answers false', async () => {
    expect(await verifyAgainstDummy('anything')).toBe(false)
  })
})
