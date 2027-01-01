import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BOT_PLAYER_ID_PREFIX, type ClientGameSnapshot } from '@rune-race/shared'
import { decideNextAction } from '../decide.js'
import type { BotAction } from '../types.js'
import { LOCAL_CHAT_NOTICE } from './local-chat.js'
import { LocalGame } from './local-game.js'

function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const HUMAN = 'human-1'

function createGame(overrides: Partial<ConstructorParameters<typeof LocalGame>[0]> = {}) {
  return new LocalGame({
    humanId: HUMAN,
    humanName: 'Dũng',
    botCount: 2,
    runesEnabled: false,
    rng: mulberry32(7),
    ...overrides,
  })
}

/** Plays the human's side the way a bot would, so a whole game can run on fake timers. */
function actAsHuman(game: LocalGame, action: BotAction): void {
  switch (action.type) {
    case 'roll':
      return game.roll()
    case 'choose_move':
      return game.chooseMove(action.moveId)
    case 'choose_swap':
      return game.chooseSwap(action.targetTokenId)
    case 'draw_cards':
      return game.drawCards(1)
    case 'confirm_draw':
      return game.confirmDraw()
    case 'finish_draw':
      return game.finishDraw()
    case 'place_marker':
      return game.placeMarker(action.heldCardId, action.cellId, action.displayedIdentityId)
    case 'confirm_placement_ready':
      return game.confirmPlacementReady()
    case 'use_leave_stable':
      return game.useLeaveStable(action.heldCardId)
    case 'select_honesty_reward':
      return game.selectHonestyReward(action.cardType)
  }
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('LocalGame setup', () => {
  it('seats the human and fills the rest with uniquely named bots of distinct colors', () => {
    const game = createGame({ botCount: 3 })
    const { players } = game.getAuthoritativeState()

    expect(players).toHaveLength(4)
    expect(players.find((p) => p.id === HUMAN)).toMatchObject({ name: 'Dũng' })
    expect(new Set(players.map((p) => p.color)).size).toBe(4)
    expect(new Set(players.map((p) => p.name)).size).toBe(4)
    for (const bot of players.filter((p) => p.id !== HUMAN)) {
      expect(bot.id.startsWith(BOT_PLAYER_ID_PREFIX)).toBe(true)
    }
    game.stop()
  })

  it('rejects a bot count outside 1-3', () => {
    expect(() => createGame({ botCount: 0 })).toThrow()
    expect(() => createGame({ botCount: 4 })).toThrow()
  })

  it('honours the rune setting and the human color', () => {
    const classic = createGame({ runesEnabled: false, humanColor: 'blue' })
    expect(classic.getSnapshot().state.rune).toBeNull()
    // The engine orders players by color, so look the human up by id.
    expect(classic.getAuthoritativeState().players.find((p) => p.id === HUMAN)?.color).toBe('blue')

    const rune = createGame({ runesEnabled: true })
    expect(rune.getSnapshot().state.rune).not.toBeNull()
    expect(rune.getSnapshot().runeView).not.toBeNull()
  })

  it('starts nothing until start() is called', () => {
    const game = createGame()
    const before = game.getAuthoritativeState().version
    vi.advanceTimersByTime(60_000)
    expect(game.getAuthoritativeState().version).toBe(before)
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('LocalGame chat', () => {
  it('opens with a notice saying the chat is pretend', () => {
    const [first, ...rest] = createGame().getChatMessages()
    expect(first).toMatchObject({ kind: 'system', text: LOCAL_CHAT_NOTICE })
    expect(rest).toHaveLength(0)
  })

  it('shows the human line at once and lets exactly one bot answer it', () => {
    const game = createGame()
    let latest = game.getChatMessages()
    game.subscribeChat((messages) => {
      latest = messages
    })

    game.sendChat('  chào mọi người  ')
    game.sendChat('có ai không?')
    expect(latest.slice(1).map((m) => m.text)).toEqual(['chào mọi người', 'có ai không?'])
    expect(latest[1]).toMatchObject({ playerId: HUMAN, playerName: 'Dũng', playerColor: 'red' })

    vi.advanceTimersByTime(5_000)
    expect(latest).toHaveLength(4)
    expect(latest[3]?.playerId.startsWith(BOT_PLAYER_ID_PREFIX)).toBe(true)
    game.stop()
  })

  it('ignores blank lines and says nothing once stopped', () => {
    const game = createGame()
    game.sendChat('   ')
    expect(game.getChatMessages()).toHaveLength(1)

    game.sendChat('hi')
    game.stop()
    expect(vi.getTimerCount()).toBe(0)
    game.sendChat('còn đó không')
    expect(game.getChatMessages()).toHaveLength(2)
  })
})

describe('LocalGame play', () => {
  it('lets the bots act and rolls for an idle human after the turn timeout', () => {
    const game = createGame({ botCount: 1 })
    const initialVersion = game.getAuthoritativeState().version
    game.start()

    vi.advanceTimersByTime(180_000)

    const state = game.getAuthoritativeState()
    expect(state.version).toBeGreaterThan(initialVersion)
    const rolls = state.events.filter((e) => e.type === 'dice_roll')
    expect(rolls.some((e) => e.playerId === HUMAN)).toBe(true)
    expect(rolls.some((e) => e.playerId.startsWith(BOT_PLAYER_ID_PREFIX))).toBe(true)
    game.stop()
  })

  it('refuses a human command that is not legal right now', () => {
    const game = createGame({ botCount: 1 })
    // Not the human's turn, or no legal move to pick yet: either way the engine refuses.
    expect(() => game.chooseMove('does-not-exist')).toThrow()
    game.stop()
  })

  it('notifies subscribers with a snapshot after every change', () => {
    const game = createGame({ botCount: 1 })
    const received: ClientGameSnapshot[] = []
    game.subscribe((snapshot) => received.push(snapshot))
    game.start()

    vi.advanceTimersByTime(60_000)

    expect(received.length).toBeGreaterThan(0)
    const versions = received.map((s) => s.version)
    expect([...versions].sort((a, b) => a - b)).toEqual(versions)
    game.stop()
  })

  it('stops cleanly: no timers left and no more commands accepted', () => {
    const game = createGame()
    game.start()
    vi.advanceTimersByTime(5_000)
    game.stop()

    expect(vi.getTimerCount()).toBe(0)
    expect(() => game.roll()).toThrow()
  })

  for (const runesEnabled of [false, true]) {
    it(`plays a whole game to the end (${runesEnabled ? 'rune' : 'classic'} mode)`, () => {
      const rng = mulberry32(runesEnabled ? 11 : 5)
      const game = createGame({ botCount: 3, runesEnabled, rng })
      let finalSnapshot: ClientGameSnapshot | null = null
      game.subscribe((snapshot) => {
        if (snapshot.state.status === 'finished') finalSnapshot = snapshot
      })
      game.start()

      const STEP_MS = 500
      const LIMIT_MS = 6 * 60 * 60 * 1000
      for (let elapsed = 0; elapsed < LIMIT_MS; elapsed += STEP_MS) {
        vi.advanceTimersByTime(STEP_MS)
        const state = game.getAuthoritativeState()
        if (state.status === 'finished') break
        const action = decideNextAction({ state, botPlayerId: HUMAN, profile: 'complex' }, rng)
        if (action) {
          try {
            actAsHuman(game, action)
          } catch {
            // Same as a real click that lost a race with a timeout: ignore and let the next step retry.
          }
        }
      }

      const state = game.getAuthoritativeState()
      expect(state.status).toBe('finished')
      expect(state.winnerId).toBeDefined()
      expect(finalSnapshot).not.toBeNull()
      // Only the bots' closing chat lines may still be pending; after them the game is silent.
      vi.advanceTimersByTime(10_000)
      expect(vi.getTimerCount()).toBe(0)
      expect(game.getChatMessages().some((m) => m.playerId.startsWith(BOT_PLAYER_ID_PREFIX))).toBe(true)
      game.stop()
    }, 120_000)
  }
})
