import type { Server as HttpServer } from 'node:http'
import type { Server as SocketIOServer } from 'socket.io'
import type {
  AdminReadinessDependencies,
  AdminReadinessMetrics,
  AdminReadinessResponse,
  CheckStatus,
  OverallStatus,
  PublicReadinessResponse,
  ReadinessCheckResult,
} from './types'

const DB_WARN_LATENCY_MS = 2_000

export type ReadinessProbeContext = {
  httpServer: HttpServer
  io: SocketIOServer
  getActiveLobbyCount: () => number
  getActiveGameCount: () => number
  getMatchmakingQueueSize: () => number
  /** Throws when the database cannot be queried. */
  pingDatabase: () => void
  corsRestricted: boolean
  startedAtMs: number
}

function probeDatabase(pingDatabase: () => void): ReadinessCheckResult {
  // Accounts, profiles and coins live in the database, so the game is not usable without it.
  const startedAt = Date.now()
  try {
    pingDatabase()
    const latencyMs = Date.now() - startedAt
    if (latencyMs >= DB_WARN_LATENCY_MS) {
      return {
        status: 'warn',
        critical: true,
        latencyMs,
        message: `Database responded slowly (${latencyMs}ms)`,
      }
    }
    return { status: 'ok', critical: true, latencyMs }
  } catch (error) {
    return {
      status: 'fail',
      critical: true,
      latencyMs: Date.now() - startedAt,
      message: error instanceof Error ? error.message : 'Database probe failed',
    }
  }
}

function probeSocket(io: SocketIOServer, httpServer: HttpServer): ReadinessCheckResult {
  const startedAt = Date.now()
  const listening = Boolean(httpServer.listening)
  if (!listening) {
    return {
      status: 'fail',
      critical: true,
      message: 'HTTP server is not listening',
    }
  }
  if (!io.httpServer) {
    return {
      status: 'fail',
      critical: true,
      message: 'Socket.IO is not attached to the HTTP server',
    }
  }
  return {
    status: 'ok',
    critical: true,
    latencyMs: Date.now() - startedAt,
  }
}

function probeApi(): ReadinessCheckResult {
  return { status: 'ok', critical: true, latencyMs: 0 }
}

export function aggregateOverallStatus(checks: Record<string, ReadinessCheckResult>): OverallStatus {
  const values = Object.values(checks)
  if (values.some((check) => check.critical && check.status === 'fail')) {
    return 'down'
  }
  if (values.some((check) => check.status === 'warn' || check.status === 'fail' || check.status === 'skipped')) {
    return 'degraded'
  }
  return 'ready'
}

function toPublicChecks(checks: Record<string, ReadinessCheckResult>): PublicReadinessResponse['checks'] {
  return Object.fromEntries(
    Object.entries(checks).map(([name, check]) => [name, { status: check.status }]),
  )
}

export async function buildReadinessReport(
  context: ReadinessProbeContext,
  options: { detail: 'public' | 'admin' },
): Promise<PublicReadinessResponse | AdminReadinessResponse> {
  const checks: Record<string, ReadinessCheckResult> = {
    api: probeApi(),
    socket: probeSocket(context.io, context.httpServer),
    database: probeDatabase(context.pingDatabase),
  }

  const status = aggregateOverallStatus(checks)
  const timestamp = new Date().toISOString()
  const base: PublicReadinessResponse = {
    status,
    timestamp,
    checks: toPublicChecks(checks),
  }

  if (options.detail === 'public') {
    return base
  }

  const dependencies: AdminReadinessDependencies = {
    corsRestricted: context.corsRestricted,
  }

  const metrics: AdminReadinessMetrics = {
    activeLobbies: context.getActiveLobbyCount(),
    activeGames: context.getActiveGameCount(),
    connectedSockets: context.io.engine.clientsCount,
    matchmakingQueueSize: context.getMatchmakingQueueSize(),
  }

  const admin: AdminReadinessResponse = {
    ...base,
    uptimeSeconds: Math.floor((Date.now() - context.startedAtMs) / 1000),
    nodeEnv: process.env.NODE_ENV ?? 'development',
    checks,
    metrics,
    dependencies,
  }

  return admin
}

export function readinessHttpStatus(status: OverallStatus): number {
  return status === 'down' ? 503 : 200
}

export function isCheckStatus(value: string): value is CheckStatus {
  return value === 'ok' || value === 'warn' || value === 'fail' || value === 'skipped'
}
