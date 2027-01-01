import './load-env.js'
import { randomUUID } from 'node:crypto'
import Fastify from 'fastify'
import cors from '@fastify/cors'
import { Server as SocketIOServer } from 'socket.io'
import type { ClientToServerEvents, ServerToClientEvents } from '@rune-race/shared'
import { BotManager } from './bot/bot-manager'
import { ChatStore } from './chat/chat-store'
import { LobbyStore } from './lobby/lobby-store'
import { GameStore } from './game/game-store'
import { setupSocketHandlers } from './socket/handlers'
import { registerRoomRoutes } from './http/rooms'
import { MatchmakingQueue, registerMatchmakingRoutes } from './http/matchmaking'
import { registerProfileRoutes } from './http/profile'
import { registerShopRoutes } from './http/shop'
import { registerPlayerRoutes } from './http/player'
import { registerAuthRoutes, registerRouteRateLimit } from './http/auth'
import { closeStorage, getStorage, resolveDataDir } from './storage'
import { hasWebBuild, registerWebApp, resolveWebDist } from './http/web-app'
import { listLanUrls } from './lib/network-addresses'
import { getAuthSecret } from './lib/auth-secret'
import { PlayStatsService } from './stats/play-stats-service'
import { registerHealthRoutes } from './http/health'
import { resolveCorsOrigins } from './lib/cors-origins'

const port = Number(process.env.PORT) || 3000
/** Set by the Dockerfile. The listen port inside a container is not the one people type in a browser. */
const IN_CONTAINER = process.env.RUNE_RACE_CONTAINER === '1'
const PUBLISHED_PORT = IN_CONTAINER ? Number(process.env.PUBLISHED_PORT) || undefined : undefined
/** `0.0.0.0` makes the server reachable from other devices; use `127.0.0.1` to keep it to this computer. */
const host = process.env.HOST?.trim() || '0.0.0.0'
const corsOrigins = resolveCorsOrigins()
const serverStartedAtMs = Date.now()

// Behind a reverse proxy, set TRUST_PROXY=true so rate limits see the real client IP instead of the proxy's.
const fastify = Fastify({ logger: true, trustProxy: process.env.TRUST_PROXY === 'true' })
const io = new SocketIOServer<ClientToServerEvents, ServerToClientEvents>(fastify.server, {
  cors: {
    origin: corsOrigins === true ? '*' : corsOrigins,
    credentials: true,
  },
})

const lobbyStore = new LobbyStore()
const gameStore = new GameStore()
const chatStore = new ChatStore()
const storage = getStorage()
getAuthSecret() // fail fast (and create the secret file on first run) instead of on the first login
const playStats = new PlayStatsService(storage, {
  error: (msg, err) => fastify.log.error({ err }, msg),
})

const botManager = new BotManager(lobbyStore, gameStore, chatStore, io)
const matchmaking = new MatchmakingQueue(lobbyStore, botManager)

setupSocketHandlers(io, lobbyStore, gameStore, chatStore, playStats, matchmaking, botManager)

lobbyStore.startCleanupTimer()
setInterval(() => {
  gameStore.tickPlacementPhases()
  gameStore.tickTurnTimeouts()
}, 1000)

registerRoomRoutes(fastify, lobbyStore)
registerMatchmakingRoutes(fastify, matchmaking)
registerProfileRoutes(fastify)
registerShopRoutes(fastify)
registerPlayerRoutes(fastify)
registerHealthRoutes(fastify, {
  io,
  lobbyStore,
  gameStore,
  matchmaking,
  pingDatabase: () => storage.ping(),
  corsRestricted: corsOrigins !== true,
  startedAtMs: serverStartedAtMs,
})

/** @deprecated Use POST /api/rooms */
fastify.post('/dev/create-room', async (request) => {
  const body = (request.body ?? {}) as { playerId?: string; playerName?: string }
  const snapshot = lobbyStore.createLobby({
    hostPlayerId: body.playerId ?? `anon-${randomUUID()}`,
    hostName: body.playerName ?? 'Host',
  })
  return { roomId: snapshot.lobbyId, lobbyId: snapshot.lobbyId, joinCode: snapshot.joinCode }
})

const shutdown = async (signal: string) => {
  fastify.log.info({ signal }, 'Shutting down')
  matchmaking.shutdown()
  botManager.shutdown()
  lobbyStore.stopCleanupTimer()
  try {
    await fastify.close()
  } catch (err) {
    fastify.log.error(err)
  }
  closeStorage()
  process.exit(0)
}

process.on('SIGINT', () => void shutdown('SIGINT'))
process.on('SIGTERM', () => void shutdown('SIGTERM'))

const start = async () => {
  try {
    await fastify.register(cors, {
      origin: corsOrigins,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization'],
      credentials: true,
    })
    if (corsOrigins !== true) {
      fastify.log.info({ corsOrigins }, 'CORS allowed origins')
    }
    await registerRouteRateLimit(fastify)
    registerAuthRoutes(fastify)
    const webDist = resolveWebDist()
    const servesWeb = hasWebBuild(webDist)
    if (servesWeb) {
      await registerWebApp(fastify, webDist)
    } else {
      fastify.get('/', async () => ({ message: 'Rune Race Server', status: 'running' }))
    }

    await fastify.listen({ port, host })

    console.log('')
    console.log('Rune Race is running.')
    if (servesWeb) {
      console.log(`  This computer:  http://localhost:${PUBLISHED_PORT ?? port}`)
      if (IN_CONTAINER) {
        // Addresses seen from inside a container are the container's own network, not the host's.
        console.log(`  Other devices:  http://<this machine's IP>:${PUBLISHED_PORT ?? port}`)
      } else {
        const lanUrls = listLanUrls(port)
        for (const { url, virtual } of lanUrls) {
          console.log(`  Other devices:  ${url}${virtual ? '   (virtual adapter - probably not reachable)' : ''}`)
        }
        if (lanUrls.length === 0) console.log('  Other devices:  (no network connection found)')
      }
    } else {
      console.log(`  API + Socket.IO on port ${port}`)
      console.log(`  No web build at ${webDist} - run "pnpm build:app", or use "pnpm dev" for the Vite dev server.`)
    }
    console.log(`  Data folder:    ${resolveDataDir()}`)
    console.log('')
  } catch (err) {
    fastify.log.error(err)
    process.exit(1)
  }
}

start()
