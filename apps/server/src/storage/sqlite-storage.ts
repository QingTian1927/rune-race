import { mkdirSync } from 'node:fs'
import path from 'node:path'
import type { DatabaseSync as DatabaseSyncType } from 'node:sqlite'
import { MIGRATIONS } from './schema'
import type {
  GameResultInput,
  ProfilePatch,
  ProfileRow,
  PurchaseResult,
  RegisterAccountInput,
  RegisterAccountResult,
  Storage,
  UserRecord,
  UserSeed,
} from './types'

// `require` (not `import`): Vite 5 / vitest 1 strip the `node:` prefix of prefix-only builtins like node:sqlite.
const { DatabaseSync } = require('node:sqlite') as typeof import('node:sqlite')

type Row = Record<string, unknown>

const PROFILE_SQL = `
  SELECT u.id, u.full_name, u.display_name, u.phone, u.is_anon,
         p.bio, p.avatar_emoji, p.total_played_seconds, p.total_games, p.total_wins,
         p.total_losses, p.coins, p.equipped_house_id, p.last_played_at
  FROM users u JOIN profiles p ON p.id = u.id
  WHERE u.id = ?`

function trimmedOrNull(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

function toProfileRow(row: Row): ProfileRow {
  return {
    id: String(row.id),
    full_name: trimmedOrNull(row.full_name),
    stored_display_name: trimmedOrNull(row.display_name),
    phone: typeof row.phone === 'string' ? row.phone : null,
    bio: typeof row.bio === 'string' ? row.bio : null,
    avatar_emoji: typeof row.avatar_emoji === 'string' ? row.avatar_emoji : null,
    is_anon: Number(row.is_anon) === 1,
    total_played_seconds: Number(row.total_played_seconds),
    total_games: Number(row.total_games),
    total_wins: Number(row.total_wins),
    total_losses: Number(row.total_losses),
    coins: Number(row.coins),
    equipped_house_id: String(row.equipped_house_id),
    last_played_at: typeof row.last_played_at === 'string' ? row.last_played_at : null,
  }
}

export class SqliteStorage implements Storage {
  private readonly db: DatabaseSyncType

  constructor(filename: string) {
    if (filename !== ':memory:') {
      mkdirSync(path.dirname(path.resolve(filename)), { recursive: true })
    }
    this.db = new DatabaseSync(filename)
    // Foreign keys are off by default in SQLite and are per-connection.
    this.db.exec('PRAGMA foreign_keys = ON')
    this.db.exec('PRAGMA busy_timeout = 5000')
    if (filename !== ':memory:') {
      this.db.exec('PRAGMA journal_mode = WAL')
      this.db.exec('PRAGMA synchronous = NORMAL')
    }
    this.migrate()
  }

  private migrate(): void {
    const current = Number(this.db.prepare('PRAGMA user_version').get()?.user_version ?? 0)
    if (current > MIGRATIONS.length) {
      throw new Error(
        `Database schema version ${current} is newer than this build supports (${MIGRATIONS.length})`,
      )
    }
    for (let version = current; version < MIGRATIONS.length; version += 1) {
      this.tx(() => {
        this.db.exec(MIGRATIONS[version])
        this.db.exec(`PRAGMA user_version = ${version + 1}`)
      })
    }
  }

  /** Synchronous transaction. The callback must not await. */
  private tx<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const result = fn()
      this.db.exec('COMMIT')
      return result
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  private selectProfile(id: string): ProfileRow | null {
    const row = this.db.prepare(PROFILE_SQL).get(id)
    return row ? toProfileRow(row) : null
  }

  upsertUser(seed: UserSeed): ProfileRow {
    return this.tx(() => {
      this.db
        .prepare(
          `INSERT INTO users (id, is_anon, display_name, full_name, phone)
           VALUES (?, ?, ?, ?, ?)
           ON CONFLICT (id) DO UPDATE SET
             is_anon = users.is_anon AND excluded.is_anon,
             display_name = COALESCE(users.display_name, excluded.display_name),
             full_name = COALESCE(users.full_name, excluded.full_name),
             phone = COALESCE(users.phone, excluded.phone)`,
        )
        .run(
          seed.id,
          seed.isAnon ? 1 : 0,
          trimmedOrNull(seed.displayName),
          trimmedOrNull(seed.fullName),
          trimmedOrNull(seed.phone),
        )
      this.db.prepare('INSERT OR IGNORE INTO profiles (id) VALUES (?)').run(seed.id)
      const profile = this.selectProfile(seed.id)
      if (!profile) throw new Error('Profile missing after upsert')
      return profile
    })
  }

  getUser(id: string): UserRecord | null {
    const row = this.db
      .prepare('SELECT id, username, is_anon, display_name, full_name, phone FROM users WHERE id = ?')
      .get(id)
    if (!row) return null
    return {
      id: String(row.id),
      username: typeof row.username === 'string' ? row.username : null,
      isAnon: Number(row.is_anon) === 1,
      displayName: trimmedOrNull(row.display_name),
      fullName: trimmedOrNull(row.full_name),
      phone: typeof row.phone === 'string' ? row.phone : null,
    }
  }

  findCredentials(username: string): { id: string; passwordHash: string } | null {
    const row = this.db
      .prepare('SELECT id, password_hash FROM users WHERE username = ? AND password_hash IS NOT NULL')
      .get(username)
    if (!row) return null
    return { id: String(row.id), passwordHash: String(row.password_hash) }
  }

  registerAccount(input: RegisterAccountInput): RegisterAccountResult {
    try {
      return this.tx((): RegisterAccountResult => {
        const taken = this.db
          .prepare('SELECT id FROM users WHERE username = ?')
          .get(input.username)
        if (taken) return { ok: false, reason: 'username_taken' }

        const existing = this.db
          .prepare('SELECT username FROM users WHERE id = ?')
          .get(input.id)
        if (existing) {
          if (existing.username !== null) return { ok: false, reason: 'already_registered' }
          this.db
            .prepare(
              `UPDATE users SET username = ?, password_hash = ?, is_anon = 0, display_name = ?,
                 full_name = COALESCE(?, full_name), phone = COALESCE(?, phone)
               WHERE id = ?`,
            )
            .run(
              input.username,
              input.passwordHash,
              input.displayName,
              trimmedOrNull(input.fullName),
              trimmedOrNull(input.phone),
              input.id,
            )
        } else {
          this.db
            .prepare(
              `INSERT INTO users (id, username, password_hash, is_anon, display_name, full_name, phone)
               VALUES (?, ?, ?, 0, ?, ?, ?)`,
            )
            .run(
              input.id,
              input.username,
              input.passwordHash,
              input.displayName,
              trimmedOrNull(input.fullName),
              trimmedOrNull(input.phone),
            )
          this.db.prepare('INSERT OR IGNORE INTO profiles (id) VALUES (?)').run(input.id)
        }

        const profile = this.selectProfile(input.id)
        if (!profile) throw new Error('Profile missing after register')
        return { ok: true, profile }
      })
    } catch (error) {
      // A concurrent writer in another process could still win the UNIQUE index.
      if (error instanceof Error && /UNIQUE constraint failed: users\.username/i.test(error.message)) {
        return { ok: false, reason: 'username_taken' }
      }
      throw error
    }
  }

  setPasswordHash(id: string, passwordHash: string): boolean {
    const result = this.db
      .prepare('UPDATE users SET password_hash = ? WHERE id = ? AND username IS NOT NULL')
      .run(passwordHash, id)
    return Number(result.changes) === 1
  }

  getProfile(id: string): ProfileRow | null {
    return this.selectProfile(id)
  }

  updateProfile(id: string, patch: ProfilePatch): ProfileRow | null {
    return this.tx(() => {
      if (!this.selectProfile(id)) return null

      const userSets: string[] = []
      const userValues: (string | null)[] = []
      if (patch.displayName !== undefined) {
        userSets.push('display_name = ?')
        userValues.push(trimmedOrNull(patch.displayName))
      }
      if (patch.phone !== undefined) {
        userSets.push('phone = ?')
        userValues.push(trimmedOrNull(patch.phone))
      }
      if (userSets.length > 0) {
        this.db.prepare(`UPDATE users SET ${userSets.join(', ')} WHERE id = ?`).run(...userValues, id)
      }

      const profileSets: string[] = []
      const profileValues: (string | null)[] = []
      if (patch.bio !== undefined) {
        profileSets.push('bio = ?')
        profileValues.push(trimmedOrNull(patch.bio))
      }
      if (patch.avatarEmoji !== undefined) {
        profileSets.push('avatar_emoji = ?')
        profileValues.push(trimmedOrNull(patch.avatarEmoji))
      }
      if (profileSets.length > 0) {
        profileSets.push(`updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`)
        this.db
          .prepare(`UPDATE profiles SET ${profileSets.join(', ')} WHERE id = ?`)
          .run(...profileValues, id)
      }

      return this.selectProfile(id)
    })
  }

  getOwnedCosmeticIds(id: string): string[] {
    return this.db
      .prepare('SELECT cosmetic_id FROM player_cosmetics WHERE player_id = ? ORDER BY acquired_at, cosmetic_id')
      .all(id)
      .map((row) => String(row.cosmetic_id))
  }

  ownsCosmetic(id: string, cosmeticId: string): boolean {
    return (
      this.db
        .prepare('SELECT 1 AS owned FROM player_cosmetics WHERE player_id = ? AND cosmetic_id = ?')
        .get(id, cosmeticId) !== undefined
    )
  }

  purchaseCosmetic(id: string, cosmeticId: string, price: number): PurchaseResult {
    return this.tx((): PurchaseResult => {
      if (!this.selectProfile(id)) return { ok: false, reason: 'no_profile' }
      if (this.ownsCosmetic(id, cosmeticId)) return { ok: false, reason: 'already_owned' }

      const spent = this.db
        .prepare('UPDATE profiles SET coins = coins - ? WHERE id = ? AND coins >= ?')
        .run(price, id, price)
      if (Number(spent.changes) !== 1) {
        const balance = Number(
          this.db.prepare('SELECT coins FROM profiles WHERE id = ?').get(id)?.coins ?? 0,
        )
        return { ok: false, reason: 'insufficient_coins', balance }
      }

      this.db
        .prepare('INSERT INTO player_cosmetics (player_id, cosmetic_id) VALUES (?, ?)')
        .run(id, cosmeticId)
      const balanceAfter = Number(
        this.db.prepare('SELECT coins FROM profiles WHERE id = ?').get(id)?.coins ?? 0,
      )
      this.db
        .prepare(
          `INSERT INTO coin_spend_transactions (player_id, reason, cosmetic_id, amount, balance_after)
           VALUES (?, 'shop_purchase', ?, ?, ?)`,
        )
        .run(id, cosmeticId, price, balanceAfter)

      const profile = this.selectProfile(id)
      if (!profile) throw new Error('Profile missing after purchase')
      return { ok: true, profile }
    })
  }

  setEquippedHouse(id: string, houseId: string): ProfileRow | null {
    return this.tx(() => {
      const updated = this.db
        .prepare(
          `UPDATE profiles SET equipped_house_id = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
           WHERE id = ?`,
        )
        .run(houseId, id)
      if (Number(updated.changes) !== 1) return null
      return this.selectProfile(id)
    })
  }

  recordGameResult(gameId: string, results: GameResultInput[]): number {
    return this.tx(() => {
      const nowIso = new Date().toISOString()
      let applied = 0
      for (const result of results) {
        const coinsRow = this.db.prepare('SELECT coins FROM profiles WHERE id = ?').get(result.playerId)
        if (!coinsRow) continue

        const balanceAfter = Math.max(0, Number(coinsRow.coins) + result.totalCoins)
        const inserted = this.db
          .prepare(
            `INSERT INTO game_results
               (player_id, game_id, outcome, capture_coins, finish_coins, total_coins, balance_after)
             VALUES (?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT (player_id, game_id) DO NOTHING`,
          )
          .run(
            result.playerId,
            gameId,
            result.outcome,
            result.captureCoins,
            result.finishCoins,
            result.totalCoins,
            balanceAfter,
          )
        if (Number(inserted.changes) !== 1) continue

        this.db
          .prepare(
            `UPDATE profiles SET
               coins = ?,
               total_games = total_games + 1,
               total_wins = total_wins + ?,
               total_losses = total_losses + ?,
               last_played_at = ?,
               updated_at = ?
             WHERE id = ?`,
          )
          .run(
            balanceAfter,
            result.outcome === 'win' ? 1 : 0,
            result.outcome === 'loss' ? 1 : 0,
            nowIso,
            nowIso,
            result.playerId,
          )
        applied += 1
      }
      return applied
    })
  }

  addPlaySeconds(id: string, seconds: number, at: Date): void {
    const whole = Math.max(0, Math.round(seconds))
    this.db
      .prepare(
        `UPDATE profiles SET total_played_seconds = total_played_seconds + ?, last_played_at = ?
         WHERE id = ?`,
      )
      .run(whole, at.toISOString(), id)
  }

  mergeProfiles(fromId: string, intoId: string): ProfileRow | null {
    if (fromId === intoId) return this.selectProfile(intoId)
    return this.tx(() => {
      const from = this.selectProfile(fromId)
      const into = this.selectProfile(intoId)
      if (!from || !into) return null

      const lastPlayedAt =
        [from.last_played_at, into.last_played_at]
          .filter((value): value is string => value !== null)
          .sort()
          .pop() ?? null

      this.db
        .prepare(
          `UPDATE profiles SET
             total_games = total_games + ?,
             total_wins = total_wins + ?,
             total_losses = total_losses + ?,
             total_played_seconds = total_played_seconds + ?,
             coins = coins + ?,
             last_played_at = ?,
             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
           WHERE id = ?`,
        )
        .run(
          from.total_games,
          from.total_wins,
          from.total_losses,
          from.total_played_seconds,
          from.coins,
          lastPlayedAt,
          intoId,
        )

      // Rows are moved before the guest user is deleted, otherwise ON DELETE CASCADE would drop them.
      this.db.prepare('UPDATE OR IGNORE player_cosmetics SET player_id = ? WHERE player_id = ?').run(intoId, fromId)
      this.db.prepare('UPDATE OR IGNORE game_results SET player_id = ? WHERE player_id = ?').run(intoId, fromId)
      this.db.prepare('UPDATE coin_spend_transactions SET player_id = ? WHERE player_id = ?').run(intoId, fromId)
      this.db.prepare('DELETE FROM users WHERE id = ?').run(fromId)

      return this.selectProfile(intoId)
    })
  }

  ping(): void {
    this.db.prepare('SELECT 1').get()
  }

  close(): void {
    this.db.close()
  }
}
