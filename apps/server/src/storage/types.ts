/** Profile as exposed by the HTTP API (field names are part of the web client contract). */
export type ProfileRow = {
  id: string
  full_name: string | null
  /** The in-game name chosen by the user (users.display_name). */
  stored_display_name: string | null
  phone: string | null
  bio: string | null
  avatar_emoji: string | null
  is_anon: boolean
  total_played_seconds: number
  total_games: number
  total_wins: number
  total_losses: number
  coins: number
  equipped_house_id: string
  last_played_at: string | null
}

/** Identity facts known when a user authenticates. Existing values are never overwritten, except `isAnon` can only go true -> false. */
export type UserSeed = {
  id: string
  isAnon: boolean
  displayName?: string | null
  fullName?: string | null
  phone?: string | null
}

export type ProfilePatch = {
  displayName?: string | null
  bio?: string | null
  avatarEmoji?: string | null
  phone?: string | null
}

export type GameOutcome = 'win' | 'loss' | 'none'

export type GameResultInput = {
  playerId: string
  outcome: GameOutcome
  captureCoins: number
  finishCoins: number
  totalCoins: number
}

/** Identity of an account. Kept separate from ProfileRow so login names never leak through the public profile API. */
export type UserRecord = {
  id: string
  username: string | null
  isAnon: boolean
  displayName: string | null
  fullName: string | null
  phone: string | null
}

export type RegisterAccountInput = {
  /** Existing guest id to upgrade in place, or a fresh id for a new account. */
  id: string
  username: string
  passwordHash: string
  displayName: string
  fullName?: string | null
  phone?: string | null
}

export type RegisterAccountResult =
  | { ok: true; profile: ProfileRow }
  | { ok: false; reason: 'username_taken' | 'already_registered' }

export type PurchaseResult =
  | { ok: true; profile: ProfileRow }
  | { ok: false; reason: 'no_profile' }
  | { ok: false; reason: 'already_owned' }
  | { ok: false; reason: 'insufficient_coins'; balance: number }

/**
 * Persistence boundary of the server. Methods are synchronous on purpose: every multi-step
 * operation runs inside one transaction and cannot interleave with another request.
 */
export interface Storage {
  /** Create the user + profile if missing, otherwise merge new identity facts. Returns the profile. */
  upsertUser(seed: UserSeed): ProfileRow
  getUser(id: string): UserRecord | null
  /** Case-insensitive. Used by login only. */
  findCredentials(username: string): { id: string; passwordHash: string } | null
  /**
   * Creates a registered account, or upgrades the guest `input.id` in place (keeping its coins and items).
   * The username check and the write happen in one transaction.
   */
  registerAccount(input: RegisterAccountInput): RegisterAccountResult
  /** Returns false when the user does not exist or is not a registered account. */
  setPasswordHash(id: string, passwordHash: string): boolean

  /** `null` when no user with this id has authenticated (unknown ids never get a profile). */
  getProfile(id: string): ProfileRow | null
  updateProfile(id: string, patch: ProfilePatch): ProfileRow | null

  getOwnedCosmeticIds(id: string): string[]
  ownsCosmetic(id: string, cosmeticId: string): boolean
  /** Atomically: not owned, coins >= price, deduct coins, grant item, log the spend. */
  purchaseCosmetic(id: string, cosmeticId: string, price: number): PurchaseResult
  setEquippedHouse(id: string, houseId: string): ProfileRow | null

  /**
   * Idempotent per (playerId, gameId): applies stats + coins once. Unknown players are skipped.
   * Returns the number of players whose result was newly recorded.
   */
  recordGameResult(gameId: string, results: GameResultInput[]): number
  addPlaySeconds(id: string, seconds: number, at: Date): void

  /** Fold a guest profile into a registered one (stats, coins, items) and delete the guest. */
  mergeProfiles(fromId: string, intoId: string): ProfileRow | null

  ping(): void
  close(): void
}
