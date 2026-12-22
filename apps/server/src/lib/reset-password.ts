import { hashAccountPassword, PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from './credentials'
import type { Storage } from '../storage'

export type ResetResult =
  | { ok: true; username: string }
  | { ok: false; reason: 'unknown_user' | 'invalid_password' }

/** Sets a new password for a registered account. Used when a player forgets theirs (there is no email recovery). */
export async function resetPassword(
  storage: Storage,
  username: string,
  newPassword: string,
): Promise<ResetResult> {
  if (newPassword.length < PASSWORD_MIN_LENGTH || newPassword.length > PASSWORD_MAX_LENGTH) {
    return { ok: false, reason: 'invalid_password' }
  }
  const credentials = storage.findCredentials(username.trim())
  if (!credentials) return { ok: false, reason: 'unknown_user' }
  const hash = await hashAccountPassword(newPassword)
  if (!storage.setPasswordHash(credentials.id, hash)) return { ok: false, reason: 'unknown_user' }
  return { ok: true, username: storage.getUser(credentials.id)?.username ?? username.trim() }
}
