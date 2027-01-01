import { io, type Socket } from 'socket.io-client'
import type { ClientToServerEvents, ServerToClientEvents } from '@rune-race/shared'
import { API_BASE } from '../config'

export type GameSocket = Socket<ServerToClientEvents, ClientToServerEvents>

let socket: GameSocket | null = null
let currentToken: string | null = null
let onAuthInvalid: (() => void) | null = null

/** Called when the server rejects the handshake token (expired, wrong secret, or the account no longer exists). */
export function setAuthInvalidHandler(handler: (() => void) | null): void {
  onAuthInvalid = handler
}

export function getSocket(token?: string | null): GameSocket {
  if (!socket) {
    currentToken = token ?? null
    const created: GameSocket = io(API_BASE || undefined, {
      transports: ['websocket', 'polling'],
      autoConnect: true,
      auth: currentToken ? { token: currentToken } : undefined,
    })
    created.on('connect_error', (error) => {
      if (error.message === 'AUTH_INVALID') onAuthInvalid?.()
    })
    socket = created
  } else if ((token ?? null) !== currentToken) {
    // JWT refresh must not drop an active lobby/game socket.
    currentToken = token ?? null
    socket.auth = currentToken ? { token: currentToken } : {}
  }
  return socket
}

export function disconnectSocket(): void {
  socket?.disconnect()
  socket = null
  currentToken = null
}

export const LOBBY_RETAIN_SESSION_KEY = 'rune-race-lobby-retain'

export function retainLobbyOnUnmount(lobbyId: string): void {
  sessionStorage.setItem(LOBBY_RETAIN_SESSION_KEY, lobbyId)
}

export function emitLeaveLobby(token: string | null | undefined, playerId: string): void {
  getSocket(token).emit('lobby:leave', { playerId })
}
