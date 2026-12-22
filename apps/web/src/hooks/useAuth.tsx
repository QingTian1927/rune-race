import { createContext, useContext, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import {
  getSession,
  login,
  logout,
  refreshSession,
  register,
  subscribeSession,
  type AuthSession,
  type AuthUser,
} from '../lib/authClient'
import { clearStoredPlayerId, syncPlayerIdFromAuth } from '../lib/playerSession'
import { isRegisteredUser } from '../lib/authUser'

type AuthContextValue = {
  user: AuthUser | null
  session: AuthSession | null
  accessToken: string | null
  loading: boolean
  isRegistered: boolean
  signUp: (params: {
    username: string
    password: string
    displayName?: string
    fullName?: string
    phone?: string
  }) => Promise<AuthSession>
  signIn: (params: { username: string; password: string }) => Promise<AuthSession>
  signOut: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

const noSession = (): AuthSession | null => null

export function AuthProvider({ children }: { children: React.ReactNode }) {
  // The server snapshot is "signed out" so prerendered HTML and the first client render agree.
  const session = useSyncExternalStore(subscribeSession, getSession, noSession)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    setReady(true)
    void refreshSession()
  }, [])

  const userId = session?.user.id ?? null
  useEffect(() => {
    if (userId) syncPlayerIdFromAuth(userId)
  }, [userId])

  const value = useMemo<AuthContextValue>(() => {
    const user = session?.user ?? null
    return {
      user,
      session,
      accessToken: session?.token ?? null,
      loading: !ready,
      isRegistered: isRegisteredUser(user),
      signUp: (params) => register(params),
      signIn: (params) => login(params),
      signOut: async () => {
        logout()
        clearStoredPlayerId()
      },
    }
  }, [ready, session])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within AuthProvider')
  return ctx
}
