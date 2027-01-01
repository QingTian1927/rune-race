import type { FastifyReply, FastifyRequest } from 'fastify'
import { getStorage, type UserRecord } from '../storage'
import { getAuthSecret } from './auth-secret'
import { signToken, verifyToken } from './auth-token'

/** What routes need to know about the caller. */
export type AuthUser = UserRecord

export function isRegisteredUser(user: AuthUser | null | undefined): boolean {
  return Boolean(user) && !user!.isAnon
}

export function issueAccessToken(user: Pick<AuthUser, 'id' | 'isAnon'>): string {
  return signToken(user, getAuthSecret())
}

/** Verifies a token and returns the account it belongs to, or null if it is invalid, expired or the account is gone. */
export function authenticateAccessToken(token: string): AuthUser | null {
  const claims = verifyToken(token, getAuthSecret())
  if (!claims) return null
  return getStorage().getUser(claims.sub)
}

export function getBearerToken(request: FastifyRequest): string | null {
  const header = request.headers.authorization
  if (!header) return null
  const [type, token] = header.split(' ')
  if (type !== 'Bearer' || !token) return null
  return token
}

export function getAuthUser(request: FastifyRequest): AuthUser | null {
  const token = getBearerToken(request)
  if (!token) return null
  return authenticateAccessToken(token)
}

export async function requireAuthUser(
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<AuthUser | null> {
  const user = getAuthUser(request)
  if (!user) {
    await reply.status(401).send({ error: 'Unauthorized' })
    return null
  }
  return user
}

export class PlayerIdClaimError extends Error {
  constructor() {
    super('Sign in required to use this player id')
    this.name = 'PlayerIdClaimError'
  }
}

/**
 * Player ids are public (lobby snapshots broadcast them), so knowing an id proves nothing.
 * An authenticated caller always acts as themselves. An unauthenticated caller may only use ids
 * that do not belong to an account (e.g. the local `anon-...` ids). Returns null when no id was given.
 */
export function resolveClaimedPlayerId(
  user: Pick<AuthUser, 'id'> | null | undefined,
  claimed: string | null | undefined,
): string | null {
  if (user) return user.id
  if (!claimed) return null
  if (getStorage().getUser(claimed)) throw new PlayerIdClaimError()
  return claimed
}
