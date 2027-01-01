import { API_BASE } from '../config'
import { disconnectSocket, setAuthInvalidHandler } from './socket'

/** Mirrors the server's AuthSession contract (apps/server/src/http/auth.ts). */
export type AuthUser = {
  id: string
  username: string | null
  isAnon: boolean
  displayName: string | null
}

export type AuthSession = {
  token: string
  user: AuthUser
}

export class AuthApiError extends Error {
  readonly status: number
  readonly code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.name = 'AuthApiError'
    this.status = status
    this.code = code
  }
}

const STORAGE_KEY = 'rune-race-session'

function isSession(value: unknown): value is AuthSession {
  if (typeof value !== 'object' || value === null) return false
  const candidate = value as { token?: unknown; user?: unknown }
  if (typeof candidate.token !== 'string' || !candidate.token) return false
  const user = candidate.user as Partial<AuthUser> | null | undefined
  return Boolean(user) && typeof user!.id === 'string' && typeof user!.isAnon === 'boolean'
}

function readStored(): AuthSession | null {
  try {
    if (typeof localStorage === 'undefined') return null
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    const parsed: unknown = JSON.parse(raw)
    return isSession(parsed) ? parsed : null
  } catch {
    return null
  }
}

let current: AuthSession | null = readStored()
const listeners = new Set<() => void>()

function emit(): void {
  listeners.forEach((listener) => listener())
}

export function getSession(): AuthSession | null {
  return current
}

/** For `useSyncExternalStore`. */
export function subscribeSession(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function setSession(next: AuthSession | null): void {
  const previousUserId = current?.user.id ?? null
  current = next
  try {
    if (next) localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
    else localStorage.removeItem(STORAGE_KEY)
  } catch {
    // Private mode / blocked storage: the session simply lasts until the tab closes.
  }
  // A connected socket keeps the identity it had at handshake; switching accounts needs a new one.
  if (previousUserId !== (next?.user.id ?? null)) disconnectSocket()
  emit()
}

// Keep several tabs in agreement about who is signed in.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key !== STORAGE_KEY) return
    const next = readStored()
    if ((next?.user.id ?? null) !== (current?.user.id ?? null)) disconnectSocket()
    current = next
    emit()
  })
}

type RequestOptions = {
  method?: 'GET' | 'POST' | 'PATCH'
  body?: unknown
  token?: string | null
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  let response: Response
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method: options.method ?? 'GET',
      headers: {
        ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
      },
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    })
  } catch {
    throw new AuthApiError(0, 'NETWORK', 'Cannot reach the server')
  }

  const payload = (await response.json().catch(() => null)) as
    | { error?: string; code?: string }
    | null
  if (!response.ok) {
    throw new AuthApiError(
      response.status,
      payload?.code ?? 'UNKNOWN',
      payload?.error ?? `Request failed (${response.status})`,
    )
  }
  return payload as T
}

/** Like `request`, but rejects bodies that are not a session (e.g. an HTML page from a misrouted proxy). */
async function requestSession(path: string, options: RequestOptions): Promise<AuthSession> {
  const payload = await request<unknown>(path, options)
  if (!isSession(payload)) {
    throw new AuthApiError(502, 'BAD_RESPONSE', 'Unexpected response from the server')
  }
  return payload
}

let pendingGuest: Promise<AuthSession> | null = null

/**
 * Creates a guest account (or returns the current one) so the player can use online features.
 * Concurrent callers (React StrictMode double effects, name-save racing a room join) share one
 * request, otherwise the loser would be an orphaned guest account.
 */
export function createGuest(displayName?: string): Promise<AuthSession> {
  pendingGuest ??= requestSession('/api/auth/guest', {
    method: 'POST',
    body: { displayName },
    token: current?.token,
  })
    .then((session) => {
      setSession(session)
      return session
    })
    .finally(() => {
      pendingGuest = null
    })
  return pendingGuest
}

/** Registers an account. If the caller is a guest, that guest is upgraded in place (id, coins and items are kept). */
export async function register(params: {
  username: string
  password: string
  displayName?: string
  fullName?: string
  phone?: string
}): Promise<AuthSession> {
  const session = await requestSession('/api/auth/register', {
    method: 'POST',
    body: params,
    token: current?.token,
  })
  setSession(session)
  return session
}

/** Logs in; a guest session on this device is folded into the account afterwards. */
export async function login(params: { username: string; password: string }): Promise<AuthSession> {
  const guestToken = current?.user.isAnon ? current.token : null
  const session = await requestSession('/api/auth/login', { method: 'POST', body: params })
  setSession(session)

  if (guestToken && (await linkGuest(guestToken, session.token)) === 'retry') {
    writePendingGuest(guestToken)
  }
  return session
}

const PENDING_GUEST_KEY = 'rune-race-pending-guest'

function writePendingGuest(token: string | null): void {
  try {
    if (token) localStorage.setItem(PENDING_GUEST_KEY, token)
    else localStorage.removeItem(PENDING_GUEST_KEY)
  } catch {
    // Storage unavailable: nothing to retry later.
  }
}

function readPendingGuest(): string | null {
  try {
    return localStorage.getItem(PENDING_GUEST_KEY)
  } catch {
    return null
  }
}

/**
 * Folds a guest into the signed-in account. 'retry' means a network/server failure, so the guest
 * token is kept (its coins are unreachable without it); a 4xx means the guest is already gone or invalid.
 */
async function linkGuest(guestToken: string, accountToken: string): Promise<'done' | 'retry'> {
  try {
    await request('/api/auth/link-anon', {
      method: 'POST',
      body: { anonToken: guestToken },
      token: accountToken,
    })
    return 'done'
  } catch (error) {
    if (error instanceof AuthApiError && error.status >= 400 && error.status < 500) return 'done'
    return 'retry'
  }
}

async function retryPendingGuest(accountToken: string): Promise<void> {
  const guestToken = readPendingGuest()
  if (!guestToken) return
  if ((await linkGuest(guestToken, accountToken)) === 'done') writePendingGuest(null)
}

/**
 * Revalidates the stored session and renews its token. A rejected token signs the user out;
 * a network failure keeps the stored session so offline start-up still works.
 */
export async function refreshSession(): Promise<AuthSession | null> {
  const stored = current
  if (!stored) return null
  try {
    const next = await requestSession('/api/auth/me', { token: stored.token })
    // Another tab may have switched accounts while this request was in flight.
    if (current?.token === stored.token) setSession(next)
    if (!next.user.isAnon) void retryPendingGuest(next.token)
    return next
  } catch (error) {
    if (error instanceof AuthApiError && error.status === 401) {
      if (current?.token === stored.token) setSession(null)
      return null
    }
    return current
  }
}

export function logout(): void {
  setSession(null)
}

// A rejected socket handshake means the stored token is no longer valid: revalidate, which signs out on 401.
setAuthInvalidHandler(() => {
  void refreshSession()
})

export async function changePassword(currentPassword: string, newPassword: string): Promise<void> {
  await request('/api/auth/password', {
    method: 'PATCH',
    body: { currentPassword, newPassword },
    token: current?.token,
  })
}
