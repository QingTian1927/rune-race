/**
 * Ordered migrations; index + 1 is the schema version stored in `PRAGMA user_version`.
 * Kept as strings (not .sql files) so `tsc` output is self-contained.
 * Never edit a released entry - append a new one.
 */
const NOW = `strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`

export const MIGRATIONS: string[] = [
  `
  CREATE TABLE users (
    id TEXT PRIMARY KEY,
    username TEXT UNIQUE COLLATE NOCASE,
    password_hash TEXT,
    is_anon INTEGER NOT NULL DEFAULT 1 CHECK (is_anon IN (0, 1)),
    display_name TEXT,
    full_name TEXT,
    phone TEXT,
    created_at TEXT NOT NULL DEFAULT (${NOW})
  );

  CREATE TABLE profiles (
    id TEXT PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    bio TEXT,
    avatar_emoji TEXT,
    total_played_seconds INTEGER NOT NULL DEFAULT 0,
    total_games INTEGER NOT NULL DEFAULT 0,
    total_wins INTEGER NOT NULL DEFAULT 0,
    total_losses INTEGER NOT NULL DEFAULT 0,
    last_played_at TEXT,
    coins INTEGER NOT NULL DEFAULT 0 CHECK (coins >= 0),
    equipped_house_id TEXT NOT NULL DEFAULT 'house_default',
    created_at TEXT NOT NULL DEFAULT (${NOW}),
    updated_at TEXT NOT NULL DEFAULT (${NOW})
  );

  CREATE TABLE player_cosmetics (
    player_id TEXT NOT NULL REFERENCES profiles (id) ON DELETE CASCADE,
    cosmetic_id TEXT NOT NULL,
    acquired_at TEXT NOT NULL DEFAULT (${NOW}),
    PRIMARY KEY (player_id, cosmetic_id)
  );

  CREATE TABLE coin_spend_transactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    player_id TEXT NOT NULL REFERENCES profiles (id) ON DELETE CASCADE,
    reason TEXT NOT NULL,
    cosmetic_id TEXT,
    amount INTEGER NOT NULL,
    balance_after INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT (${NOW})
  );
  CREATE INDEX idx_coin_spend_player_created ON coin_spend_transactions (player_id, created_at);

  -- One row per (player, game): makes stats + coin settlement idempotent.
  CREATE TABLE game_results (
    player_id TEXT NOT NULL REFERENCES profiles (id) ON DELETE CASCADE,
    game_id TEXT NOT NULL,
    outcome TEXT NOT NULL CHECK (outcome IN ('win', 'loss', 'none')),
    capture_coins INTEGER NOT NULL DEFAULT 0,
    finish_coins INTEGER NOT NULL DEFAULT 0,
    total_coins INTEGER NOT NULL,
    balance_after INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT (${NOW}),
    PRIMARY KEY (player_id, game_id)
  );
  CREATE INDEX idx_game_results_player_created ON game_results (player_id, created_at);
  `,
]
