import { updateDisplayName } from './api'
import { createGuest, getSession, refreshSession } from './authClient'
import { getDisplayName } from './authUser'
import { getPlayerName, syncPlayerIdFromAuth } from './playerSession'

export type OnlineSession = {
  playerId: string
  playerName: string
  accessToken: string | null
}

/**
 * Ensures an account exists before online play (lazy guest account).
 * Reuses the stored session (registered or guest); otherwise creates a guest on the server.
 */
export async function ensureOnlineSession(displayName: string): Promise<OnlineSession> {
  const trimmed = displayName.trim() || getPlayerName() || 'Player'
  let session = getSession() ?? (await createGuest(trimmed))

  if (session.user.isAnon && getDisplayName(session.user) !== trimmed) {
    await updateDisplayName(session.token, trimmed)
    session = (await refreshSession()) ?? session
  }

  syncPlayerIdFromAuth(session.user.id)
  return {
    playerId: session.user.id,
    playerName: getDisplayName(session.user),
    accessToken: session.token,
  }
}
