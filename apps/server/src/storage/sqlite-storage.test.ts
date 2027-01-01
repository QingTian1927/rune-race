import { beforeEach, describe, expect, it } from 'vitest'
import { SqliteStorage } from './sqlite-storage'
import type { GameResultInput } from './types'

const ALICE = '11111111-1111-4111-8111-111111111111'
const BOB = '22222222-2222-4222-8222-222222222222'
const GUEST = '33333333-3333-4333-8333-333333333333'

function win(playerId: string, totalCoins: number): GameResultInput {
  return { playerId, outcome: 'win', captureCoins: 0, finishCoins: totalCoins, totalCoins }
}

let storage: SqliteStorage

beforeEach(() => {
  storage = new SqliteStorage(':memory:')
})

describe('upsertUser / getProfile', () => {
  it('creates a user with an empty profile', () => {
    const profile = storage.upsertUser({ id: ALICE, isAnon: false, displayName: ' Alice ' })
    expect(profile).toMatchObject({
      id: ALICE,
      stored_display_name: 'Alice',
      is_anon: false,
      coins: 0,
      total_games: 0,
      equipped_house_id: 'house_default',
    })
  })

  it('does not overwrite an existing display name and never turns a registered user back into a guest', () => {
    storage.upsertUser({ id: ALICE, isAnon: false, displayName: 'Alice' })
    storage.updateProfile(ALICE, { displayName: 'Alicia' })
    const again = storage.upsertUser({ id: ALICE, isAnon: true, displayName: 'Stale name' })
    expect(again.stored_display_name).toBe('Alicia')
    expect(again.is_anon).toBe(false)
  })

  it('upgrades a guest to registered and fills missing identity fields', () => {
    storage.upsertUser({ id: GUEST, isAnon: true })
    const upgraded = storage.upsertUser({ id: GUEST, isAnon: false, fullName: 'Guest Person', phone: '0123' })
    expect(upgraded).toMatchObject({ is_anon: false, full_name: 'Guest Person', phone: '0123' })
  })

  it('returns null for ids that never authenticated', () => {
    expect(storage.getProfile(ALICE)).toBeNull()
  })
})

describe('accounts', () => {
  it('registers a new account and finds its credentials case-insensitively', () => {
    const result = storage.registerAccount({ id: ALICE, username: 'Alice', passwordHash: 'h1', displayName: 'Al' })
    expect(result.ok && result.profile.is_anon).toBe(false)
    expect(storage.findCredentials('aLICE')).toEqual({ id: ALICE, passwordHash: 'h1' })
    expect(storage.getUser(ALICE)).toMatchObject({ username: 'Alice', isAnon: false, displayName: 'Al' })
  })

  it('upgrades a guest in place and refuses a second registration of the same id', () => {
    storage.upsertUser({ id: GUEST, isAnon: true, displayName: 'Guest' })
    const result = storage.registerAccount({ id: GUEST, username: 'grown', passwordHash: 'h', displayName: 'Grown' })
    expect(result.ok).toBe(true)
    expect(storage.getUser(GUEST)).toMatchObject({ username: 'grown', isAnon: false, displayName: 'Grown' })

    const again = storage.registerAccount({ id: GUEST, username: 'other', passwordHash: 'h', displayName: 'x' })
    expect(again).toEqual({ ok: false, reason: 'already_registered' })
  })

  it('rejects a taken username without creating anything', () => {
    storage.registerAccount({ id: ALICE, username: 'alice', passwordHash: 'h', displayName: 'A' })
    const result = storage.registerAccount({ id: BOB, username: 'ALICE', passwordHash: 'h', displayName: 'B' })
    expect(result).toEqual({ ok: false, reason: 'username_taken' })
    expect(storage.getUser(BOB)).toBeNull()
  })

  it('does not return credentials for guests, and changes passwords only for registered users', () => {
    storage.upsertUser({ id: GUEST, isAnon: true })
    expect(storage.findCredentials('guest')).toBeNull()
    expect(storage.setPasswordHash(GUEST, 'x')).toBe(false)

    storage.registerAccount({ id: ALICE, username: 'alice', passwordHash: 'old', displayName: 'A' })
    expect(storage.setPasswordHash(ALICE, 'new')).toBe(true)
    expect(storage.findCredentials('alice')?.passwordHash).toBe('new')
  })
})

describe('recordGameResult', () => {
  it('credits coins and stats exactly once per (player, game)', () => {
    storage.upsertUser({ id: ALICE, isAnon: false })
    expect(storage.recordGameResult('game-1', [win(ALICE, 800)])).toBe(1)
    expect(storage.recordGameResult('game-1', [win(ALICE, 800)])).toBe(0)

    const profile = storage.getProfile(ALICE)
    expect(profile).toMatchObject({ coins: 800, total_games: 1, total_wins: 1, total_losses: 0 })
    expect(profile?.last_played_at).not.toBeNull()
  })

  it('records a loss, and a game without a winner only counts as played', () => {
    storage.upsertUser({ id: ALICE, isAnon: false })
    storage.recordGameResult('game-1', [
      { playerId: ALICE, outcome: 'loss', captureCoins: 0, finishCoins: 400, totalCoins: 400 },
    ])
    storage.recordGameResult('game-2', [
      { playerId: ALICE, outcome: 'none', captureCoins: 0, finishCoins: 400, totalCoins: 400 },
    ])
    expect(storage.getProfile(ALICE)).toMatchObject({
      coins: 800,
      total_games: 2,
      total_wins: 0,
      total_losses: 1,
    })
  })

  it('never lets the balance go below zero', () => {
    storage.upsertUser({ id: ALICE, isAnon: false })
    storage.recordGameResult('game-1', [
      { playerId: ALICE, outcome: 'loss', captureCoins: -300, finishCoins: 0, totalCoins: -300 },
    ])
    expect(storage.getProfile(ALICE)?.coins).toBe(0)
  })

  it('skips players that are not known users and still settles the others', () => {
    storage.upsertUser({ id: ALICE, isAnon: false })
    expect(storage.recordGameResult('game-1', [win(BOB, 800), win(ALICE, 800)])).toBe(1)
    expect(storage.getProfile(BOB)).toBeNull()
    expect(storage.getProfile(ALICE)?.coins).toBe(800)
  })
})

describe('purchaseCosmetic', () => {
  beforeEach(() => {
    storage.upsertUser({ id: ALICE, isAnon: false })
    storage.recordGameResult('game-1', [win(ALICE, 1000)])
  })

  it('deducts coins, grants the item and logs the spend', () => {
    const result = storage.purchaseCosmetic(ALICE, 'house_a', 600)
    expect(result.ok).toBe(true)
    expect(storage.getProfile(ALICE)?.coins).toBe(400)
    expect(storage.getOwnedCosmeticIds(ALICE)).toEqual(['house_a'])
    expect(storage.ownsCosmetic(ALICE, 'house_a')).toBe(true)
  })

  it('rejects when coins are insufficient and leaves everything untouched', () => {
    const result = storage.purchaseCosmetic(ALICE, 'house_a', 1500)
    expect(result).toEqual({ ok: false, reason: 'insufficient_coins', balance: 1000 })
    expect(storage.getProfile(ALICE)?.coins).toBe(1000)
    expect(storage.getOwnedCosmeticIds(ALICE)).toEqual([])
  })

  it('rejects a second purchase of the same item without charging again', () => {
    storage.purchaseCosmetic(ALICE, 'house_a', 300)
    const again = storage.purchaseCosmetic(ALICE, 'house_a', 300)
    expect(again).toEqual({ ok: false, reason: 'already_owned' })
    expect(storage.getProfile(ALICE)?.coins).toBe(700)
  })

  it('reports an unknown player', () => {
    expect(storage.purchaseCosmetic(BOB, 'house_a', 1)).toEqual({ ok: false, reason: 'no_profile' })
  })
})

describe('setEquippedHouse / updateProfile', () => {
  it('stores the equipped house and profile edits', () => {
    storage.upsertUser({ id: ALICE, isAnon: false })
    expect(storage.setEquippedHouse(ALICE, 'house_a')?.equipped_house_id).toBe('house_a')
    const updated = storage.updateProfile(ALICE, { bio: ' hi ', avatarEmoji: '🙂', phone: '' })
    expect(updated).toMatchObject({ bio: 'hi', avatar_emoji: '🙂', phone: null })
    expect(storage.setEquippedHouse(BOB, 'house_a')).toBeNull()
    expect(storage.updateProfile(BOB, { bio: 'x' })).toBeNull()
  })
})

describe('addPlaySeconds', () => {
  it('accumulates play time', () => {
    storage.upsertUser({ id: ALICE, isAnon: false })
    storage.addPlaySeconds(ALICE, 90, new Date('2026-01-01T00:00:00Z'))
    storage.addPlaySeconds(ALICE, 30.4, new Date('2026-01-02T00:00:00Z'))
    expect(storage.getProfile(ALICE)).toMatchObject({
      total_played_seconds: 120,
      last_played_at: '2026-01-02T00:00:00.000Z',
    })
  })
})

describe('mergeProfiles', () => {
  it('folds a guest into a registered account and removes the guest', () => {
    storage.upsertUser({ id: ALICE, isAnon: false })
    storage.upsertUser({ id: GUEST, isAnon: true })
    storage.recordGameResult('game-1', [win(ALICE, 500)])
    storage.recordGameResult('game-2', [win(GUEST, 1000)])
    storage.addPlaySeconds(GUEST, 60, new Date())
    storage.purchaseCosmetic(GUEST, 'house_a', 400)

    const merged = storage.mergeProfiles(GUEST, ALICE)

    expect(merged).toMatchObject({ coins: 1100, total_games: 2, total_wins: 2, total_played_seconds: 60 })
    expect(storage.getProfile(GUEST)).toBeNull()
    expect(storage.getOwnedCosmeticIds(ALICE)).toEqual(['house_a'])
  })

  it('does nothing when either side is unknown', () => {
    storage.upsertUser({ id: ALICE, isAnon: false })
    storage.recordGameResult('game-1', [win(ALICE, 500)])
    expect(storage.mergeProfiles(GUEST, ALICE)).toBeNull()
    expect(storage.getProfile(ALICE)?.coins).toBe(500)
  })

  it('does not apply a game to the merged account twice when the guest result is replayed', () => {
    storage.upsertUser({ id: ALICE, isAnon: false })
    storage.upsertUser({ id: GUEST, isAnon: true })
    storage.recordGameResult('game-1', [win(GUEST, 1000)])
    storage.mergeProfiles(GUEST, ALICE)
    expect(storage.recordGameResult('game-1', [win(ALICE, 1000)])).toBe(0)
    expect(storage.getProfile(ALICE)?.coins).toBe(1000)
  })
})
