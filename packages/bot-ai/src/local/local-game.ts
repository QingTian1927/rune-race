import {
  BOT_PLAYER_ID_PREFIX,
  PLAYER_COLORS,
  buildClientGameSnapshot,
  type BotProfile,
  type ChatMessage,
  type ClientGameSnapshot,
  type GameEvent,
  type GameState,
  type Player,
  type PlayerColor,
  type RuneCardType,
} from '@rune-race/shared'
import {
  createInitialGameState,
  handleChooseMove,
  handleChooseSwap,
  handleConfirmDraw,
  handleConfirmPlacementReady,
  handleDrawCards,
  handleFinishDraw,
  handlePlaceMarker,
  handleRoll,
  handleSelectHonestyReward,
  handleUseLeaveStable,
  tickPlacementPhase,
  type GameCommandResult,
} from '@rune-race/game-engine'
import { decideNextAction, getActionDelayMs, getAnimationPaddingMs } from '../decide.js'
import { randomBotName } from '../names.js'
import { pickBotProfile } from '../profile.js'
import type { BotAction, Rng } from '../types.js'
import { LocalChat, type LocalChatListener } from './local-chat.js'

/**
 * A whole game against bots that runs inside the caller's process (the browser tab): no server,
 * no socket. It plays the role of the server's GameStore + BotManager for one game:
 *  - it owns the authoritative GameState and applies every command through the game engine,
 *  - it drives the bots (same decide → delay → re-decide loop as the server's BotManager),
 *  - it enforces the turn timeouts and closes the rune placement phase.
 * The human sees the game through {@link ClientGameSnapshot}s, exactly like an online client, so
 * the bots' hidden markers stay hidden.
 */

export const LOCAL_MIN_BOTS = 1
export const LOCAL_MAX_BOTS = PLAYER_COLORS.length - 1

const TICK_INTERVAL_MS = 1_000
const TURN_ROLL_TIMEOUT_MS = 10_000
const TURN_MOVE_CHOICE_TIMEOUT_MS = 20_000
const MAX_CONSECUTIVE_FAILURES = 5
const RETRY_DELAY_MS = 800

export interface LocalGameOptions {
  humanId: string
  humanName: string
  /** 1-3 computer opponents. */
  botCount: number
  runesEnabled: boolean
  humanColor?: PlayerColor
  /** Injectable for tests. Defaults to Math.random. */
  rng?: Rng
  /** Injectable for tests. Defaults to Date.now. */
  now?: () => number
  gameId?: string
}

export type LocalGameListener = (snapshot: ClientGameSnapshot) => void

interface BotSeat {
  id: string
  profile: BotProfile
}

interface TurnTimeoutTrack {
  key: string
  startedAt: number
}

export class LocalGame {
  readonly humanId: string
  readonly gameId: string

  private state: GameState
  private readonly bots: BotSeat[]
  private readonly chat: LocalChat
  private readonly rng: Rng
  private readonly now: () => number
  private readonly listeners = new Set<LocalGameListener>()
  private readonly botTimers = new Map<string, ReturnType<typeof setTimeout>>()
  private readonly botFailures = new Map<string, number>()
  private turnTimeout: TurnTimeoutTrack | null = null
  private tickTimer: ReturnType<typeof setInterval> | null = null
  private started = false
  private stopped = false

  constructor(options: LocalGameOptions) {
    const botCount = Math.floor(options.botCount)
    if (!Number.isFinite(botCount) || botCount < LOCAL_MIN_BOTS || botCount > LOCAL_MAX_BOTS) {
      throw new Error(`botCount must be between ${LOCAL_MIN_BOTS} and ${LOCAL_MAX_BOTS}`)
    }

    this.rng = options.rng ?? Math.random
    this.now = options.now ?? Date.now
    this.humanId = options.humanId
    this.gameId = options.gameId ?? `local-${Math.floor(this.rng() * 0xffffffff).toString(16)}`

    const humanColor = options.humanColor ?? PLAYER_COLORS[0]!
    const freeColors = PLAYER_COLORS.filter((color) => color !== humanColor)

    const players: Player[] = [{ id: options.humanId, name: options.humanName, color: humanColor }]
    const takenNames = [options.humanName]
    this.bots = []
    for (let i = 0; i < botCount; i += 1) {
      const name = randomBotName(takenNames, this.rng)
      takenNames.push(name)
      // The index keeps ids unique without needing crypto.randomUUID (unavailable on plain-HTTP LAN pages).
      const id = `${BOT_PLAYER_ID_PREFIX}${this.gameId}-${i}`
      players.push({ id, name, color: freeColors[i]! })
      this.bots.push({ id, profile: pickBotProfile(this.rng) })
    }

    this.state = createInitialGameState({
      gameId: this.gameId,
      players,
      firstPlayerId: players[Math.floor(this.rng() * players.length)]!.id,
      runesEnabled: options.runesEnabled,
    })

    this.chat = new LocalChat({
      gameId: this.gameId,
      bots: this.bots,
      rng: this.rng,
      now: this.now,
      getState: () => this.state,
    })
  }

  /** Latest snapshot for the human, carrying the full event history (like a client joining mid-game). */
  getSnapshot(): ClientGameSnapshot {
    return buildClientGameSnapshot(this.state, this.humanId, this.state.events)
  }

  /** The authoritative, unredacted state. For tests and debugging; never hand it to the UI. */
  getAuthoritativeState(): GameState {
    return this.state
  }

  subscribe(listener: LocalGameListener): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  getChatMessages(): ChatMessage[] {
    return this.chat.getMessages()
  }

  /** The listener gets the whole chat history every time a message is added. */
  subscribeChat(listener: LocalChatListener): () => void {
    return this.chat.subscribe(listener)
  }

  /** A chat line from the human. Also allowed after the game has finished. */
  sendChat(text: string): void {
    if (this.stopped) return
    this.chat.send(this.humanId, text)
  }

  /** Starts the clock and lets the bots act. Idempotent. */
  start(): void {
    if (this.started || this.stopped) return
    this.started = true
    this.syncTurnTimeout()
    this.tickTimer = setInterval(() => this.tick(), TICK_INTERVAL_MS)
    this.chat.onGameStart()
    this.scheduleBots(this.state.events)
  }

  /** Cancels every timer. The game cannot be resumed afterwards. */
  stop(): void {
    this.stopped = true
    this.clearTimers()
    this.chat.stop()
    this.listeners.clear()
  }

  // --- Human commands (same names as the server's GameStore; they throw when the engine refuses) ---

  roll(): void {
    this.apply(this.humanId, (state, playerId) => handleRoll(state, playerId, this.rollDie))
  }

  chooseMove(moveId: string): void {
    this.apply(this.humanId, (state, playerId) => handleChooseMove(state, playerId, moveId))
  }

  chooseSwap(targetTokenId: string): void {
    this.apply(this.humanId, (state, playerId) => handleChooseSwap(state, playerId, targetTokenId))
  }

  drawCards(count: number): void {
    this.apply(this.humanId, (state, playerId) => handleDrawCards(state, playerId, count))
  }

  confirmDraw(): void {
    this.apply(this.humanId, handleConfirmDraw)
  }

  finishDraw(): void {
    this.apply(this.humanId, handleFinishDraw)
  }

  placeMarker(heldCardId: string, cellId: number, displayedIdentityId: string): void {
    this.apply(this.humanId, (state, playerId) =>
      handlePlaceMarker(state, playerId, heldCardId, cellId, displayedIdentityId),
    )
  }

  confirmPlacementReady(): void {
    this.apply(this.humanId, handleConfirmPlacementReady)
  }

  useLeaveStable(heldCardId: string): void {
    this.apply(this.humanId, (state, playerId) => handleUseLeaveStable(state, playerId, heldCardId))
  }

  selectHonestyReward(cardType: RuneCardType): void {
    this.apply(this.humanId, (state, playerId) => handleSelectHonestyReward(state, playerId, cardType))
  }

  // --- Internals ---

  private readonly rollDie = (): number => 1 + Math.floor(this.rng() * 6)

  private apply(
    playerId: string,
    command: (state: GameState, playerId: string) => GameCommandResult,
  ): void {
    if (this.stopped) throw new Error('Game has ended')
    const result = command(this.state, playerId)
    if (!result.success) throw new Error(result.error.message)
    this.commit(result.state, result.events)
  }

  private commit(state: GameState, events: GameEvent[]): void {
    this.state = state
    this.syncTurnTimeout()

    const snapshot = buildClientGameSnapshot(state, this.humanId, events)
    for (const listener of [...this.listeners]) listener(snapshot)

    if (this.stopped) return
    if (this.started) this.chat.onEvents(events)
    if (state.status === 'finished') {
      // Chat timers stay alive so the bots can still say gg.
      this.turnTimeout = null
      this.clearTimers()
      if (this.started) this.chat.onGameFinished()
      return
    }
    if (this.started) this.scheduleBots(events)
  }

  private clearTimers(): void {
    for (const timer of this.botTimers.values()) clearTimeout(timer)
    this.botTimers.clear()
    this.botFailures.clear()
    if (this.tickTimer !== null) {
      clearInterval(this.tickTimer)
      this.tickTimer = null
    }
  }

  // --- Bot driver (mirrors apps/server/src/bot/bot-manager.ts) ---

  private scheduleBots(events: GameEvent[]): void {
    if (this.state.status !== 'playing') return
    const padding = getAnimationPaddingMs(events)
    for (const bot of this.bots) {
      const action = decideNextAction(
        { state: this.state, botPlayerId: bot.id, profile: bot.profile },
        this.rng,
      )
      if (!action) continue
      this.scheduleBot(bot, getActionDelayMs(bot.profile, action.type, this.rng) + padding)
    }
  }

  private scheduleBot(bot: BotSeat, delayMs: number): void {
    if (this.botTimers.has(bot.id)) return
    const timer = setTimeout(() => {
      this.botTimers.delete(bot.id)
      this.runBot(bot)
    }, delayMs)
    this.botTimers.set(bot.id, timer)
  }

  private runBot(bot: BotSeat): void {
    if (this.stopped || this.state.status !== 'playing') return

    // Decide again now: the state may have moved on since the action was scheduled.
    const action = decideNextAction(
      { state: this.state, botPlayerId: bot.id, profile: bot.profile },
      this.rng,
    )
    if (!action) return

    try {
      this.apply(bot.id, (state, playerId) => this.executeBotAction(state, playerId, action))
      this.botFailures.delete(bot.id)
    } catch {
      // The command was rejected (for example a rune cell was taken meanwhile): retry with a fresh decision.
      const failures = (this.botFailures.get(bot.id) ?? 0) + 1
      this.botFailures.set(bot.id, failures)
      if (failures < MAX_CONSECUTIVE_FAILURES && !this.stopped) this.scheduleBot(bot, RETRY_DELAY_MS)
    }
  }

  private executeBotAction(state: GameState, botId: string, action: BotAction): GameCommandResult {
    switch (action.type) {
      case 'roll':
        return handleRoll(state, botId, this.rollDie)
      case 'choose_move':
        return handleChooseMove(state, botId, action.moveId)
      case 'choose_swap':
        return handleChooseSwap(state, botId, action.targetTokenId)
      case 'draw_cards':
        return handleDrawCards(state, botId, 1)
      case 'confirm_draw':
        return handleConfirmDraw(state, botId)
      case 'finish_draw':
        return handleFinishDraw(state, botId)
      case 'place_marker':
        return handlePlaceMarker(
          state,
          botId,
          action.heldCardId,
          action.cellId,
          action.displayedIdentityId,
        )
      case 'confirm_placement_ready':
        return handleConfirmPlacementReady(state, botId)
      case 'use_leave_stable':
        return handleUseLeaveStable(state, botId, action.heldCardId)
      case 'select_honesty_reward':
        return handleSelectHonestyReward(state, botId, action.cardType)
    }
  }

  // --- Clock: placement window and turn timeouts (mirrors apps/server/src/game/game-store.ts) ---

  private turnTimeoutKey(state: GameState): string | null {
    if (state.status !== 'playing') return null
    const phase = state.turn.phase
    if (phase === 'waiting_roll' || phase === 'leave_stable_phase') return `${state.turn.id}:roll`
    if (phase === 'waiting_choice' && state.turn.legalMoves.length > 1) return `${state.turn.id}:choice`
    return null
  }

  private syncTurnTimeout(): void {
    const key = this.turnTimeoutKey(this.state)
    if (!key) {
      this.turnTimeout = null
      return
    }
    if (!this.turnTimeout || this.turnTimeout.key !== key) {
      this.turnTimeout = { key, startedAt: this.now() }
    }
  }

  private tick(): void {
    if (this.stopped || this.state.status !== 'playing') return
    const now = this.now()

    if (this.state.turn.phase === 'placement_phase') {
      const before = this.state
      const next = tickPlacementPhase(before, now)
      if (next !== before) this.commit(next, next.events.slice(before.events.length))
      return
    }

    const track = this.turnTimeout
    if (!track) return
    const state = this.state
    const phase = state.turn.phase
    const playerId = state.turn.currentPlayerId

    try {
      if (track.key.endsWith(':roll') && (phase === 'waiting_roll' || phase === 'leave_stable_phase')) {
        if (now - track.startedAt >= TURN_ROLL_TIMEOUT_MS) {
          this.apply(playerId, (s, id) => handleRoll(s, id, this.rollDie))
        }
        return
      }
      if (
        track.key.endsWith(':choice') &&
        phase === 'waiting_choice' &&
        state.turn.legalMoves.length > 1 &&
        now - track.startedAt >= TURN_MOVE_CHOICE_TIMEOUT_MS
      ) {
        const first = state.turn.legalMoves[0]
        if (first) this.apply(playerId, (s, id) => handleChooseMove(s, id, first.id))
      }
    } catch {
      // The phase changed between the tick and the command; the next tick re-evaluates.
    }
  }
}
