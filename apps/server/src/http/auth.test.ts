import Fastify, { type FastifyInstance } from 'fastify'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { signToken } from '../lib/auth-token'
import { getAuthSecret } from '../lib/auth-secret'
import { createRateLimiter } from '../lib/rate-limit'
import { LobbyStore } from '../lobby/lobby-store'
import { getStorage } from '../storage'
import {
  createAuthRateLimits,
  registerAuthRoutes,
  registerRouteRateLimit,
  type AuthRateLimits,
  type AuthSession,
} from './auth'
import { registerProfileRoutes } from './profile'
import { registerRoomRoutes } from './rooms'
import { registerShopRoutes } from './shop'

let app: FastifyInstance
let lobbyStore: LobbyStore

async function buildApp(limits: AuthRateLimits = createAuthRateLimits()) {
  app = Fastify()
  lobbyStore = new LobbyStore()
  await registerRouteRateLimit(app)
  registerAuthRoutes(app, limits)
  registerProfileRoutes(app)
  registerShopRoutes(app)
  registerRoomRoutes(app, lobbyStore)
  await app.ready()
}

beforeEach(async () => {
  await buildApp()
})

afterEach(async () => {
  await app.close()
})

async function post(url: string, payload: unknown, token?: string) {
  return app.inject({
    method: 'POST',
    url,
    payload: payload as object,
    headers: token ? { authorization: `Bearer ${token}` } : {},
  })
}

async function get(url: string, token?: string) {
  return app.inject({ method: 'GET', url, headers: token ? { authorization: `Bearer ${token}` } : {} })
}

async function newGuest(displayName = 'Guest'): Promise<AuthSession> {
  const res = await post('/api/auth/guest', { displayName })
  expect(res.statusCode).toBe(201)
  return res.json<AuthSession>()
}

async function newAccount(username = 'alice', password = 'correct-horse'): Promise<AuthSession> {
  const res = await post('/api/auth/register', { username, password, displayName: username })
  expect(res.statusCode).toBe(201)
  return res.json<AuthSession>()
}

function giveCoins(playerId: string, amount: number) {
  getStorage().recordGameResult(`seed-${playerId}-${amount}`, [
    { playerId, outcome: 'win', captureCoins: 0, finishCoins: amount, totalCoins: amount },
  ])
}

describe('guest', () => {
  it('creates a guest whose token works, and is idempotent when called with that token', async () => {
    const guest = await newGuest('Guesty')
    expect(guest.user).toMatchObject({ username: null, isAnon: true, displayName: 'Guesty' })

    const inventory = await get('/api/shop/inventory', guest.token)
    expect(inventory.statusCode).toBe(200)
    expect(inventory.json()).toMatchObject({ coins: 0 })

    const again = await post('/api/auth/guest', {}, guest.token)
    expect(again.statusCode).toBe(200)
    expect(again.json<AuthSession>().user.id).toBe(guest.user.id)
  })

  it('rate-limits guest creation per IP', async () => {
    await app.close()
    await buildApp({ ...createAuthRateLimits(), guest: createRateLimiter({ max: 2, windowMs: 60_000 }) })
    expect((await post('/api/auth/guest', {})).statusCode).toBe(201)
    expect((await post('/api/auth/guest', {})).statusCode).toBe(201)
    const blocked = await post('/api/auth/guest', {})
    expect(blocked.statusCode).toBe(429)
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0)
  })
})

describe('register / login / me', () => {
  it('registers, logs in and returns the same account from /me', async () => {
    const registered = await newAccount('Alice', 'correct-horse')
    expect(registered.user).toMatchObject({ username: 'Alice', isAnon: false })

    const login = await post('/api/auth/login', { username: 'alice', password: 'correct-horse' })
    expect(login.statusCode).toBe(200)
    const session = login.json<AuthSession>()
    expect(session.user.id).toBe(registered.user.id)

    const me = await get('/api/auth/me', session.token)
    expect(me.statusCode).toBe(200)
    expect(me.json<AuthSession>().user.id).toBe(registered.user.id)
  })

  it('answers an unknown user and a wrong password identically', async () => {
    await newAccount('alice')
    const wrongPassword = await post('/api/auth/login', { username: 'alice', password: 'nope-nope-nope' })
    const unknownUser = await post('/api/auth/login', { username: 'nobody', password: 'nope-nope-nope' })
    expect(wrongPassword.statusCode).toBe(401)
    expect(unknownUser.statusCode).toBe(401)
    expect(unknownUser.body).toBe(wrongPassword.body)
  })

  it('rejects a username that differs only by case, and bad input', async () => {
    await newAccount('Alice')
    const taken = await post('/api/auth/register', { username: 'aLiCe', password: 'another-password' })
    expect(taken.statusCode).toBe(409)
    expect(taken.json()).toMatchObject({ code: 'USERNAME_TAKEN' })

    const badName = await post('/api/auth/register', { username: 'a b', password: 'another-password' })
    expect(badName.statusCode).toBe(400)
    const shortPassword = await post('/api/auth/register', { username: 'bob', password: 'short' })
    expect(shortPassword.statusCode).toBe(400)
  })

  it('upgrades a guest in place, keeping its id and coins', async () => {
    const guest = await newGuest()
    giveCoins(guest.user.id, 700)

    const res = await post('/api/auth/register', { username: 'upgraded', password: 'correct-horse' }, guest.token)
    expect(res.statusCode).toBe(201)
    const account = res.json<AuthSession>()
    expect(account.user).toMatchObject({ id: guest.user.id, isAnon: false, username: 'upgraded' })

    const inventory = await get('/api/shop/inventory', account.token)
    expect(inventory.json()).toMatchObject({ coins: 700 })
  })

  it('keeps the guest name on upgrade and never falls back to the login name', async () => {
    const guest = await newGuest('Guesty')
    const upgraded = await post('/api/auth/register', { username: 'login_name', password: 'correct-horse' }, guest.token)
    expect(upgraded.json<AuthSession>().user.displayName).toBe('Guesty')

    const fresh = await post('/api/auth/register', { username: 'another_login', password: 'correct-horse' })
    expect(fresh.json<AuthSession>().user.displayName).toBe('Player')
  })

  it('refuses to register while signed in to a registered account', async () => {
    const account = await newAccount('alice')
    const res = await post('/api/auth/register', { username: 'second', password: 'correct-horse' }, account.token)
    expect(res.statusCode).toBe(409)
    expect(res.json()).toMatchObject({ code: 'ALREADY_SIGNED_IN' })
  })

  it('rate-limits repeated logins for one account', async () => {
    await app.close()
    await buildApp({
      ...createAuthRateLimits(),
      loginPerAccount: createRateLimiter({ max: 2, windowMs: 60_000 }),
    })
    await newAccount('alice')
    const attempt = () => post('/api/auth/login', { username: 'alice', password: 'wrong-password' })
    expect((await attempt()).statusCode).toBe(401)
    expect((await attempt()).statusCode).toBe(401)
    expect((await attempt()).statusCode).toBe(429)
  })
})

describe('per-IP route limits', () => {
  it.each([
    ['GET', '/api/auth/me', 120],
    ['POST', '/api/auth/login', 30],
    ['PATCH', '/api/auth/password', 30],
    ['POST', '/api/auth/link-anon', 30],
  ] as const)('%s %s answers 429 after %i requests a minute', async (method, url, max) => {
    // A new username each time, so the per-account login limit stays out of the way.
    const hit = (i: number) =>
      app.inject({ method, url, payload: method === 'GET' ? undefined : { username: `user${i}`, password: 'x' } })

    for (let i = 0; i < max; i++) expect((await hit(i)).statusCode).toBe(401)

    const blocked = await hit(max)
    expect(blocked.statusCode).toBe(429)
    expect(blocked.json()).toMatchObject({ code: 'RATE_LIMITED', error: 'Too many requests, try again later' })
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0)
  })
})

describe('token validation', () => {
  it('rejects tampered, expired, foreign-secret and orphaned tokens', async () => {
    const account = await newAccount('alice')
    const id = account.user.id
    const day = 24 * 3600 * 1000

    const expired = signToken({ id, isAnon: false }, getAuthSecret(), Date.now() - 31 * day)
    const foreign = signToken({ id, isAnon: false }, 'x'.repeat(40))
    const tampered = `${account.token.slice(0, -3)}AAA`
    for (const token of [expired, foreign, tampered, 'garbage']) {
      expect((await get('/api/profile', token)).statusCode).toBe(401)
    }
    expect((await get('/api/profile', account.token)).statusCode).toBe(200)

    // A valid token for an account that no longer exists is useless.
    const guest = await newGuest()
    getStorage().mergeProfiles(guest.user.id, id)
    expect((await get('/api/profile', guest.token)).statusCode).toBe(401)
  })
})

describe('password change', () => {
  it('requires the current password and swaps the credentials', async () => {
    const account = await newAccount('alice', 'old-password-1')
    const patch = (payload: object, token = account.token) =>
      app.inject({
        method: 'PATCH',
        url: '/api/auth/password',
        payload,
        headers: { authorization: `Bearer ${token}` },
      })

    expect((await patch({ currentPassword: 'wrong-wrong', newPassword: 'new-password-2' })).statusCode).toBe(401)
    expect((await patch({ currentPassword: 'old-password-1', newPassword: 'short' })).statusCode).toBe(400)
    expect((await patch({ currentPassword: 'old-password-1', newPassword: 'new-password-2' })).statusCode).toBe(200)

    expect((await post('/api/auth/login', { username: 'alice', password: 'old-password-1' })).statusCode).toBe(401)
    expect((await post('/api/auth/login', { username: 'alice', password: 'new-password-2' })).statusCode).toBe(200)

    const guest = await newGuest()
    expect((await patch({ currentPassword: 'x', newPassword: 'new-password-3' }, guest.token)).statusCode).toBe(403)
  })
})

describe('link-anon', () => {
  it('folds a guest into the account when the guest proves itself with its token', async () => {
    const account = await newAccount('alice')
    const guest = await newGuest()
    giveCoins(guest.user.id, 300)

    const res = await post('/api/auth/link-anon', { anonToken: guest.token }, account.token)
    expect(res.statusCode).toBe(200)
    expect(res.json()).toMatchObject({ merged: true, profile: { coins: 300 } })
    expect(getStorage().getUser(guest.user.id)).toBeNull()
  })

  it('does not accept a public id, a registered account, or a missing token', async () => {
    const account = await newAccount('alice')
    const guest = await newGuest()
    const other = await newAccount('bob')

    const byId = await post('/api/auth/link-anon', { anonId: guest.user.id }, account.token)
    expect(byId.statusCode).toBe(400)
    expect(getStorage().getUser(guest.user.id)).not.toBeNull()

    const registeredAsGuest = await post('/api/auth/link-anon', { anonToken: other.token }, account.token)
    expect(registeredAsGuest.statusCode).toBe(404)
    expect(getStorage().getUser(other.user.id)).not.toBeNull()

    const asGuest = await post('/api/auth/link-anon', { anonToken: guest.token }, guest.token)
    expect(asGuest.statusCode).toBe(403)
  })
})

describe('player ids are not credentials', () => {
  it('stops an anonymous caller from creating a room as an existing account', async () => {
    const account = await newAccount('alice')

    const spoofed = await post('/api/rooms', { playerId: account.user.id })
    expect(spoofed.statusCode).toBe(403)

    const authed = await post('/api/rooms', { playerId: 'someone-else' }, account.token)
    expect(authed.statusCode).toBe(200)
    expect(authed.json()).toMatchObject({ playerId: account.user.id })

    const local = await post('/api/rooms', { playerId: 'anon-local-1' })
    expect(local.statusCode).toBe(200)
    expect(local.json()).toMatchObject({ playerId: 'anon-local-1' })
  })
})

describe('privacy', () => {
  it('does not expose the login name on the public profile', async () => {
    const registered = await post('/api/auth/register', {
      username: 'secret_login',
      password: 'correct-horse',
      displayName: 'Shown Name',
    })
    const account = registered.json<AuthSession>()
    const res = await get(`/api/profile/${account.user.id}`)
    expect(res.statusCode).toBe(200)
    expect(res.json()).toMatchObject({ display_name: 'Shown Name' })
    expect(JSON.stringify(res.json())).not.toContain('secret_login')
    expect(res.json()).not.toHaveProperty('username')
  })
})
