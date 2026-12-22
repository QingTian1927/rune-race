import { beforeEach, describe, expect, it } from 'vitest'
import type { GameState } from '@rune-race/shared'
import { SqliteStorage } from '../storage'
import { buildGameResults, PlayStatsService } from './play-stats-service'

const ALICE = '11111111-1111-4111-8111-111111111111'
const BOB = '22222222-2222-4222-8222-222222222222'

function finishedState(winnerId: string | undefined): GameState {
  return {
    roomId: 'game-1',
    version: 1,
    status: 'finished',
    players: [
      { id: ALICE, name: 'A', color: 'red' },
      { id: BOB, name: 'B', color: 'blue' },
      { id: 'bot-xyz', name: 'Bot', color: 'green' },
      { id: 'anon-guest', name: 'Guest', color: 'yellow' },
    ],
    tokens: [],
    turn: {
      id: 't1',
      currentPlayerId: ALICE,
      diceResult: null,
      phase: 'turn_end',
      legalMoves: [],
      startTime: 0,
    },
    phase: 'turn_end',
    currentPlayerIndex: 0,
    events: [
      { type: 'token_finished', timestamp: 1, playerId: ALICE, details: { playerId: ALICE, rank: 1 } },
    ],
    winnerId,
    updatedAt: 0,
    config: { runesEnabled: true },
    rune: null,
  }
}

describe('buildGameResults', () => {
  it('only covers real accounts and marks win/loss from the winner', () => {
    const results = buildGameResults(finishedState(ALICE))
    expect(results.map((r) => [r.playerId, r.outcome])).toEqual([
      [ALICE, 'win'],
      [BOB, 'loss'],
    ])
    expect(results[0].finishCoins).toBeGreaterThan(results[1].finishCoins)
  })

  it('counts the game as played only when the winner is not a real account', () => {
    const results = buildGameResults(finishedState('bot-xyz'))
    expect(results.every((r) => r.outcome === 'none')).toBe(true)
  })
})

describe('PlayStatsService', () => {
  let storage: SqliteStorage
  let stats: PlayStatsService

  beforeEach(() => {
    storage = new SqliteStorage(':memory:')
    storage.upsertUser({ id: ALICE, isAnon: false })
    stats = new PlayStatsService(storage)
  })

  it('applies a finished game once even if the finish callback fires twice', () => {
    const state = finishedState(ALICE)
    stats.onGameFinished('game-1', state)
    const afterFirst = storage.getProfile(ALICE)
    stats.onGameFinished('game-1', state)

    expect(storage.getProfile(ALICE)).toEqual(afterFirst)
    expect(afterFirst).toMatchObject({ total_games: 1, total_wins: 1 })
    expect(afterFirst?.coins).toBeGreaterThan(0)
  })

  it('does not create profiles for ids that never authenticated', () => {
    stats.onGameFinished('game-1', finishedState(ALICE))
    expect(storage.getProfile(BOB)).toBeNull()
  })

  it('ignores games that are not finished', () => {
    stats.onGameFinished('game-1', { ...finishedState(ALICE), status: 'in_progress' } as GameState)
    expect(storage.getProfile(ALICE)?.total_games).toBe(0)
  })

  it('adds play time once per session', () => {
    stats.onPresenceConnected(ALICE)
    stats.onLobbyLeft(ALICE)
    stats.onLobbyLeft(ALICE)
    expect(storage.getProfile(ALICE)?.total_played_seconds).toBe(1)
  })
})
