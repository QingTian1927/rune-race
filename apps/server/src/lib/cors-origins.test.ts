import { afterEach, describe, expect, it } from 'vitest'
import { resolveCorsOrigins } from './cors-origins'

describe('resolveCorsOrigins', () => {
  const env = process.env

  afterEach(() => {
    process.env = env
  })

  it('lists CLIENT_ORIGIN entries without trailing slashes or duplicates', () => {
    process.env = {
      ...env,
      CLIENT_ORIGIN: 'https://game.example.com/, http://localhost:5173 ,https://game.example.com',
    }
    expect(resolveCorsOrigins()).toEqual(['https://game.example.com', 'http://localhost:5173'])
  })

  it('ignores the removed ADMIN_ORIGIN', () => {
    process.env = { ...env, CLIENT_ORIGIN: '', ADMIN_ORIGIN: 'https://admin.example.com' }
    expect(resolveCorsOrigins()).toBe(true)
  })

  it('returns true when no origins configured', () => {
    process.env = { ...env, CLIENT_ORIGIN: '' }
    expect(resolveCorsOrigins()).toBe(true)
  })
})
