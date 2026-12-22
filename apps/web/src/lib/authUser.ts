import type { AuthUser } from './authClient'

export function isRegisteredUser(user: AuthUser | null | undefined): boolean {
  return Boolean(user) && !user!.isAnon
}

export function isAnonUser(user: AuthUser | null | undefined): boolean {
  return Boolean(user) && user!.isAnon
}

export function getDisplayName(user: AuthUser | null | undefined): string {
  return user?.displayName?.trim() || 'Player'
}
