import type { GameState } from '@rune-race/shared'
import { computeCoinSettlement, isCoinEligiblePlayer } from '@rune-race/shared'
import { isUuidLike } from '../lib/uuid'
import type { GameOutcome, GameResultInput, Storage } from '../storage'

type Logger = { error: (msg: string, err?: unknown) => void }

/** Per-player stats written to the profile: finished-game results (with coins) and play time. */
export class PlayStatsService {
  private readonly sessionStartedAtMs = new Map<string, number>()

  constructor(
    private readonly storage: Storage,
    private readonly logger: Logger = { error: () => undefined },
  ) {}

  /** Starts the play-time clock the first time a player connects to a lobby. */
  onPresenceConnected(playerId: string): void {
    if (!this.sessionStartedAtMs.has(playerId)) {
      this.sessionStartedAtMs.set(playerId, Date.now())
    }
  }

  /** Stops the clock and adds the elapsed time to the player's profile. */
  onLobbyLeft(playerId: string): void {
    const startedAt = this.sessionStartedAtMs.get(playerId)
    if (startedAt === undefined) return
    this.sessionStartedAtMs.delete(playerId)
    const seconds = Math.max(1, Math.round((Date.now() - startedAt) / 1000))
    try {
      this.storage.addPlaySeconds(playerId, seconds, new Date())
    } catch (error) {
      this.logger.error('play_time_update_failed', error)
    }
  }

  /** Idempotent per (player, game): safe to call more than once for the same game. */
  onGameFinished(gameId: string, state: GameState): void {
    if (state.status !== 'finished') return
    try {
      this.storage.recordGameResult(gameId, buildGameResults(state))
    } catch (error) {
      this.logger.error('game_result_record_failed', error)
    }
  }
}

export function buildGameResults(state: GameState): GameResultInput[] {
  const settlement = computeCoinSettlement(state)
  const hasWinner = isUuidLike(state.winnerId)

  const results: GameResultInput[] = []
  for (const player of state.players) {
    if (!isUuidLike(player.id) || !isCoinEligiblePlayer(player.id)) continue
    const breakdown = settlement[player.id] ?? { capture: 0, finish: 0, total: 0 }
    const outcome: GameOutcome = !hasWinner ? 'none' : state.winnerId === player.id ? 'win' : 'loss'
    results.push({
      playerId: player.id,
      outcome,
      captureCoins: breakdown.capture,
      finishCoins: breakdown.finish,
      totalCoins: breakdown.total,
    })
  }
  return results
}
