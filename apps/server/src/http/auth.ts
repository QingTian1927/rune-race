import { randomUUID } from 'node:crypto'
import rateLimit from '@fastify/rate-limit'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import {
  authenticateAccessToken,
  getAuthUser,
  isRegisteredUser,
  issueAccessToken,
  requireAuthUser,
  type AuthUser,
} from '../lib/auth'
import {
  hashAccountPassword,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  verifyAccountPassword,
  verifyAgainstDummy,
} from '../lib/credentials'
import { createRateLimiter, type RateLimiter } from '../lib/rate-limit'
import { getStorage, type ProfileRow } from '../storage'

export const USERNAME_PATTERN = /^[A-Za-z0-9_.-]{3,20}$/
const DISPLAY_NAME_MAX_LENGTH = 50
const FULL_NAME_MAX_LENGTH = 100
const PHONE_MAX_LENGTH = 30

/** Response contract shared by guest / register / login / me. */
export type AuthSession = {
  token: string
  user: {
    id: string
    username: string | null
    isAnon: boolean
    displayName: string | null
  }
}

type LinkResponse = {
  merged: boolean
  profile: ProfileRow & { display_name: string | null }
}

function toSession(user: AuthUser): AuthSession {
  return {
    token: issueAccessToken(user),
    user: {
      id: user.id,
      username: user.username,
      isAnon: user.isAnon,
      displayName: user.displayName,
    },
  }
}

function toLinkProfile(row: ProfileRow): LinkResponse['profile'] {
  return { ...row, display_name: row.stored_display_name }
}

function reject(reply: FastifyReply, status: number, code: string, error: string) {
  return reply.status(status).send({ error, code })
}

function clean(value: unknown, maxLength: number): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed ? trimmed.slice(0, maxLength) : null
}

function passwordProblem(password: unknown): string | null {
  if (typeof password !== 'string') return 'Password is required'
  if (password.length < PASSWORD_MIN_LENGTH) {
    return `Password must be at least ${PASSWORD_MIN_LENGTH} characters`
  }
  if (password.length > PASSWORD_MAX_LENGTH) {
    return `Password must be at most ${PASSWORD_MAX_LENGTH} characters`
  }
  return null
}

export type AuthRateLimits = {
  guest: RateLimiter
  register: RateLimiter
  loginPerAccount: RateLimiter
}

export function createAuthRateLimits(): AuthRateLimits {
  const minute = 60_000
  return {
    guest: createRateLimiter({ max: 30, windowMs: minute }),
    register: createRateLimiter({ max: 10, windowMs: minute }),
    loginPerAccount: createRateLimiter({ max: 8, windowMs: minute }),
  }
}

function limited(reply: FastifyReply, limiter: RateLimiter, key: string): boolean {
  if (limiter.allow(key)) return false
  void reply
    .header('Retry-After', String(limiter.retryAfterSeconds(key)))
    .status(429)
    .send({ error: 'Too many requests, try again later', code: 'RATE_LIMITED' })
  return true
}

/**
 * Enables the per-IP limits that routes declare in their `config.rateLimit`. The plugin attaches to
 * routes as they are declared, so await this before `registerAuthRoutes`.
 */
export async function registerRouteRateLimit(fastify: FastifyInstance): Promise<void> {
  await fastify.register(rateLimit, {
    global: false,
    errorResponseBuilder: () => ({
      statusCode: 429,
      error: 'Too many requests, try again later',
      code: 'RATE_LIMITED',
    }),
  })
}

export function registerAuthRoutes(
  fastify: FastifyInstance,
  limits: AuthRateLimits = createAuthRateLimits(),
): void {
  // Without the plugin the route limits below would be silently ignored.
  if (!fastify.hasDecorator('rateLimit')) throw new Error('Call registerRouteRateLimit first')

  /** Creates a guest (no password). Called again with a valid token it just returns that account. */
  fastify.post('/api/auth/guest', async (request, reply) => {
    const existing = getAuthUser(request)
    if (existing) return toSession(existing)

    if (limited(reply, limits.guest, request.ip)) return

    const body = (request.body ?? {}) as { displayName?: unknown }
    const displayName = clean(body.displayName, DISPLAY_NAME_MAX_LENGTH) ?? 'Player'
    const storage = getStorage()
    const id = randomUUID()
    storage.upsertUser({ id, isAnon: true, displayName })
    const user = storage.getUser(id)
    if (!user) return reject(reply, 500, 'INTERNAL', 'Could not create guest')
    return reply.status(201).send(toSession(user))
  })

  /** Creates an account, or upgrades the calling guest in place so its coins and items are kept. */
  fastify.post('/api/auth/register', async (request, reply) => {
    if (limited(reply, limits.register, request.ip)) return

    const caller = getAuthUser(request)
    if (caller && isRegisteredUser(caller)) {
      return reject(reply, 409, 'ALREADY_SIGNED_IN', 'Already signed in to a registered account')
    }

    const body = (request.body ?? {}) as Record<string, unknown>
    const username = typeof body.username === 'string' ? body.username.trim() : ''
    if (!USERNAME_PATTERN.test(username)) {
      return reject(
        reply,
        400,
        'INVALID_USERNAME',
        'Username must be 3-20 characters: letters, digits, "_", "." or "-"',
      )
    }
    const problem = passwordProblem(body.password)
    if (problem) return reject(reply, 400, 'INVALID_PASSWORD', problem)

    // Never default to the login name: display names are public (lobbies, profiles).
    const displayName =
      clean(body.displayName, DISPLAY_NAME_MAX_LENGTH) ?? caller?.displayName ?? 'Player'

    // Hash before touching the database: scrypt is slow and the transaction must stay short.
    const passwordHash = await hashAccountPassword(body.password as string)
    const storage = getStorage()
    const result = storage.registerAccount({
      id: caller?.id ?? randomUUID(),
      username,
      passwordHash,
      displayName,
      fullName: clean(body.fullName, FULL_NAME_MAX_LENGTH),
      phone: clean(body.phone, PHONE_MAX_LENGTH),
    })

    if (!result.ok) {
      return result.reason === 'username_taken'
        ? reject(reply, 409, 'USERNAME_TAKEN', 'Username is already taken')
        : reject(reply, 409, 'ALREADY_SIGNED_IN', 'Already signed in to a registered account')
    }

    const user = storage.getUser(result.profile.id)
    if (!user) return reject(reply, 500, 'INTERNAL', 'Could not create account')
    return reply.status(201).send(toSession(user))
  })

  fastify.post('/api/auth/login', { config: { rateLimit: { max: 30, timeWindow: 60_000 } } }, async (request, reply) => {
    const body = (request.body ?? {}) as Record<string, unknown>
    const username = typeof body.username === 'string' ? body.username.trim() : ''
    const password = typeof body.password === 'string' ? body.password : ''
    // Per IP (route config), and per account so one account cannot be brute-forced from many addresses.
    if (limited(reply, limits.loginPerAccount, username.toLowerCase())) return

    const invalid = () => reject(reply, 401, 'INVALID_CREDENTIALS', 'Wrong username or password')
    if (!username || !password || password.length > PASSWORD_MAX_LENGTH) {
      await verifyAgainstDummy(password.slice(0, PASSWORD_MAX_LENGTH))
      return invalid()
    }

    const storage = getStorage()
    const credentials = storage.findCredentials(username)
    const ok = credentials
      ? await verifyAccountPassword(password, credentials.passwordHash)
      : await verifyAgainstDummy(password)
    if (!credentials || !ok) return invalid()

    const user = storage.getUser(credentials.id)
    if (!user) return invalid()
    return toSession(user)
  })

  /** Returns the current account with a freshly signed token (keeps registered sessions alive). */
  // Generous: every page load calls this, and players on one network can share an address.
  fastify.get('/api/auth/me', { config: { rateLimit: { max: 120, timeWindow: 60_000 } } }, async (request, reply) => {
    const user = await requireAuthUser(request, reply)
    if (!user) return
    return toSession(user)
  })

  fastify.patch('/api/auth/password', { config: { rateLimit: { max: 30, timeWindow: 60_000 } } }, async (request, reply) => {
    const user = await requireAuthUser(request, reply)
    if (!user) return
    if (!isRegisteredUser(user)) {
      return reject(reply, 403, 'REGISTERED_ONLY', 'Guests do not have a password')
    }
    if (limited(reply, limits.loginPerAccount, `pw:${user.id}`)) return

    const body = (request.body ?? {}) as { currentPassword?: unknown; newPassword?: unknown }
    const problem = passwordProblem(body.newPassword)
    if (problem) return reject(reply, 400, 'INVALID_PASSWORD', problem)

    const storage = getStorage()
    const credentials = user.username ? storage.findCredentials(user.username) : null
    const current = typeof body.currentPassword === 'string' ? body.currentPassword : ''
    if (
      !credentials ||
      current.length > PASSWORD_MAX_LENGTH ||
      !(await verifyAccountPassword(current, credentials.passwordHash))
    ) {
      return reject(reply, 401, 'INVALID_CREDENTIALS', 'Wrong current password')
    }

    const newHash = await hashAccountPassword(body.newPassword as string)
    if (!storage.setPasswordHash(user.id, newHash)) {
      return reject(reply, 404, 'NOT_FOUND', 'Account not found')
    }
    return { ok: true }
  })

  /**
   * After logging into an existing account on a device that already has a guest session:
   * folds that guest into the account. The guest is proven with its own token, never by its (public) id.
   */
  fastify.post('/api/auth/link-anon', { config: { rateLimit: { max: 30, timeWindow: 60_000 } } }, async (request: FastifyRequest, reply) => {
    const user = await requireAuthUser(request, reply)
    if (!user) return
    if (!isRegisteredUser(user)) {
      return reject(reply, 403, 'REGISTERED_ONLY', 'Only registered accounts can link guest progress')
    }

    const body = (request.body ?? {}) as { anonToken?: unknown }
    const anonToken = typeof body.anonToken === 'string' ? body.anonToken.trim() : ''
    if (!anonToken) return reject(reply, 400, 'ANON_TOKEN_REQUIRED', 'anonToken required')

    const storage = getStorage()
    const anon = authenticateAccessToken(anonToken)
    // Only a guest can be folded in; otherwise any account could swallow another one.
    if (!anon || !anon.isAnon) return reject(reply, 404, 'NOT_FOUND', 'Anon profile not found')

    if (anon.id === user.id) {
      const existing = storage.getProfile(user.id)
      if (!existing) return reject(reply, 404, 'NOT_FOUND', 'User profile not found')
      return { merged: false, profile: toLinkProfile(existing) } satisfies LinkResponse
    }

    const merged = storage.mergeProfiles(anon.id, user.id)
    if (!merged) return reject(reply, 500, 'INTERNAL', 'Merge failed')
    return { merged: true, profile: toLinkProfile(merged) } satisfies LinkResponse
  })
}
