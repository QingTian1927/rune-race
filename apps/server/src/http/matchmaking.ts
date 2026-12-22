import type { FastifyInstance, FastifyReply } from 'fastify'
import {
  LOBBY_MAX_PLAYERS,
  MATCHMAKING_SOLO_BOT_SECONDS,
  MATCHMAKING_TIER_2_SECONDS,
  MATCHMAKING_TIER_3_SECONDS,
  MATCHMAKING_TIER_4_SECONDS,
} from '@rune-race/shared'
import type { BotManager } from '../bot/bot-manager'
import type { LobbyStore } from '../lobby/lobby-store'
import {
  getAuthUser,
  PlayerIdClaimError,
  resolveClaimedPlayerId,
  type AuthUser,
} from '../lib/auth'

interface QueueEntry {
  playerId: string
  playerName: string
  joinedAt: number
}

export class MatchmakingQueue {
  private queue: QueueEntry[] = []
  private interval: ReturnType<typeof setInterval> | null = null
  private matchedResults = new Map<string, { lobbyId: string; joinCode: string }>()

  constructor(
    private lobbyStore: LobbyStore,
    private botManager?: BotManager,
  ) {
    this.interval = setInterval(() => this.tick(), 1000)
  }

  join(playerId: string, playerName: string): void {
    this.matchedResults.delete(playerId)
    if (this.queue.some((e) => e.playerId === playerId)) return
    this.queue.push({ playerId, playerName, joinedAt: Date.now() })
  }

  leave(playerId: string): void {
    this.queue = this.queue.filter((e) => e.playerId !== playerId)
    this.matchedResults.delete(playerId)
  }

  getQueueSize(): number {
    return this.queue.length
  }

  clearMatchesForLobby(lobbyId: string): void {
    for (const [playerId, result] of this.matchedResults) {
      if (result.lobbyId === lobbyId) {
        this.matchedResults.delete(playerId)
      }
    }
  }

  getStatus(playerId: string): {
    status: 'idle' | 'queued' | 'matched'
    waitedSeconds: number
    queueSize: number
    lobbyId?: string
    joinCode?: string
  } {
    const matched = this.matchedResults.get(playerId)
    if (matched) {
      const lobbyStillExists = Boolean(this.lobbyStore.getSnapshot(matched.lobbyId))
      if (!lobbyStillExists) {
        this.matchedResults.delete(playerId)
      } else {
        return {
          status: 'matched',
          waitedSeconds: 0,
          queueSize: this.queue.length,
          lobbyId: matched.lobbyId,
          joinCode: matched.joinCode,
        }
      }
    }

    const entry = this.queue.find((e) => e.playerId === playerId)
    if (!entry) {
      return { status: 'idle', waitedSeconds: 0, queueSize: this.queue.length }
    }
    return {
      status: 'queued',
      waitedSeconds: Math.floor((Date.now() - entry.joinedAt) / 1000),
      queueSize: this.queue.length,
    }
  }

  private tick(): void {
    if (this.queue.length === 0) return

    const now = Date.now()
    const oldestWait = Math.max(...this.queue.map((e) => (now - e.joinedAt) / 1000))

    let batchSize: number | null = null

    if (this.queue.length >= 4 && oldestWait >= MATCHMAKING_TIER_4_SECONDS) {
      batchSize = 4
    } else if (this.queue.length === 3 && oldestWait >= MATCHMAKING_TIER_3_SECONDS) {
      batchSize = 3
    } else if (this.queue.length === 2 && oldestWait >= MATCHMAKING_TIER_2_SECONDS) {
      batchSize = 2
    } else if (this.queue.length === 1 && oldestWait >= MATCHMAKING_SOLO_BOT_SECONDS) {
      batchSize = 1
    }

    if (!batchSize) return

    const batch = this.queue.splice(0, batchSize)
    this.createMatch(batch)
  }

  private createMatch(batch: QueueEntry[]): void {
    const host = batch[0]
    const snapshot = this.lobbyStore.createLobby({
      hostPlayerId: host.playerId,
      hostName: host.playerName,
      visibility: 'public',
      name: `Match ${snapshotJoinSuffix()}`,
    })
    const lobbyId = snapshot.lobbyId

    for (let i = 1; i < batch.length; i += 1) {
      this.lobbyStore.joinLobby({
        lobbyId,
        playerId: batch[i].playerId,
        playerName: batch[i].playerName,
      })
    }

    const botCount = LOBBY_MAX_PLAYERS - batch.length
    if (botCount > 0) {
      if (!this.botManager) {
        throw new Error('Bot filler is not configured')
      }
      this.botManager.fillBotsToLobby(lobbyId, host.playerId, botCount)
    }

    this.lobbyStore.assignAutoColorsToHumans(lobbyId)

    const finalSnapshot = this.lobbyStore.getSnapshot(lobbyId)
    if (!finalSnapshot) return

    for (const entry of batch) {
      this.matchedResults.set(entry.playerId, {
        lobbyId,
        joinCode: finalSnapshot.joinCode,
      })
    }
  }

  shutdown(): void {
    if (this.interval) clearInterval(this.interval)
  }
}

function snapshotJoinSuffix(): string {
  return Math.random().toString(36).slice(2, 6)
}

const FORBIDDEN = Symbol('forbidden')

/** Resolves who the request acts as; replies 403 itself (and returns FORBIDDEN) for a claimed account id. */
function claimPlayerId(
  reply: FastifyReply,
  user: AuthUser | null,
  claimed: string | undefined,
): string | null | typeof FORBIDDEN {
  try {
    return resolveClaimedPlayerId(user, claimed)
  } catch (error) {
    if (error instanceof PlayerIdClaimError) {
      void reply.status(403).send({ error: error.message })
      return FORBIDDEN
    }
    throw error
  }
}

export function registerMatchmakingRoutes(
  fastify: FastifyInstance,
  queue: MatchmakingQueue,
): void {
  fastify.post('/api/matchmaking/join', async (request, reply) => {
    const body = request.body as { playerId: string; playerName: string }
    const user = getAuthUser(request)
    const playerId = claimPlayerId(reply, user, body.playerId)
    if (playerId === FORBIDDEN) return
    const playerName =
      body.playerName ??
      user?.displayName ??
      'Player'

    if (!playerId || !playerName) {
      return { error: 'playerId and playerName required' }
    }
    queue.join(playerId, playerName)
    return queue.getStatus(playerId)
  })

  fastify.delete('/api/matchmaking/leave', async (request, reply) => {
    const body = request.body as { playerId: string } | undefined
    const user = getAuthUser(request)
    const playerId = claimPlayerId(reply, user, body?.playerId)
    if (playerId === FORBIDDEN) return
    if (playerId) queue.leave(playerId)
    return { status: 'left' }
  })

  fastify.get('/api/matchmaking/status', async (request, reply) => {
    const { playerId } = request.query as { playerId?: string }
    const user = getAuthUser(request)
    const resolvedId = claimPlayerId(reply, user, playerId)
    if (resolvedId === FORBIDDEN) return
    if (!resolvedId) return { error: 'playerId required' }
    return queue.getStatus(resolvedId)
  })
}
