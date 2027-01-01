# Server architecture

## Source layout

```
apps/server/src/
├── index.ts              # Fastify + Socket.IO bootstrap, serves the web app
├── load-env.ts           # Load the repo-root `.env` (only in a source checkout)
├── http/
│   ├── auth.ts           # guest / register / login / me / password / link-anon, rate limits
│   ├── matchmaking.ts    # Matchmaking queue + routes
│   ├── profile.ts        # Public profile fetch + owner update
│   ├── shop.ts           # House cosmetics catalog, purchase, equip
│   ├── player.ts         # Display name patch
│   ├── rooms.ts          # GET/POST /api/rooms
│   ├── health.ts         # /health, /ready
│   └── web-app.ts        # Static web app + SPA fallback (same origin)
├── socket/
│   ├── handlers.ts           # lobby:*, game:*, chat:* handlers
│   └── player-socket-registry.ts  # playerId → sockets (kick / removal notify)
├── storage/              # Persistence boundary
│   ├── types.ts          # `Storage` interface (synchronous; multi-step ops are transactions)
│   ├── schema.ts         # Versioned migrations (PRAGMA user_version)
│   ├── sqlite-storage.ts # node:sqlite implementation
│   └── index.ts          # getStorage(), DATA_DIR resolution
├── stats/play-stats-service.ts  # Game results, coins and play time → storage
├── chat/chat-store.ts    # In-memory lobby chat
├── lobby/lobby-store.ts  # Lobby lifecycle, ready/countdown, host actions
├── game/game-store.ts    # Game sessions; delegates to game-engine (+ rune commands)
├── health/               # Readiness probes
├── cli/reset-password.ts # `pnpm reset-password <username>`
└── lib/
    ├── auth.ts           # Token → account, claimed-player-id rule
    ├── auth-token.ts     # HMAC-signed tokens (guest: no expiry, registered: 30 days)
    ├── auth-secret.ts    # AUTH_SECRET or DATA_DIR/auth-secret (never regenerated if unreadable)
    ├── credentials.ts    # scrypt password hashing
    ├── rate-limit.ts     # In-memory fixed-window limiter
    ├── network-addresses.ts  # LAN URLs printed at startup
    ├── join-code.ts      # 8-char case-sensitive codes
    ├── password.ts       # Lobby (room) password hashing
    └── cors-origins.ts
```

## Data flow

```mermaid
sequenceDiagram
  participant C as Client
  participant S as Socket handlers
  participant L as LobbyStore
  participant G as GameStore
  participant E as game-engine
  participant A as HTTP API + SQLite

  C->>S: lobby:join / lobby:ready
  S->>L: joinLobby / setReady
  L-->>C: lobby:snapshot
  Note over L: All ready → 5s countdown
  L->>G: onGameStart (runesEnabled from lobby)
  G->>E: createInitialGameState
  G-->>C: game:state_snapshot (per viewer via buildClientGameSnapshot)

  C->>A: GET/PATCH /api/profile + auth token
  A-->>C: profile row / merge result

  C->>S: game:draw_cards / place_marker / roll / choose_move
  S->>G: drawCards / placeMarker / roll / chooseMove
  G->>E: rune + classic handlers
  G-->>C: game:state_snapshot (delta events + runeView)

  C->>S: chat:send
  S-->>C: chat:message (lobby room)
```

## Socket rooms

| Room name | Members | Purpose |
|-----------|---------|---------|
| `lobby:{lobbyId}` | Players in that lobby | `lobby:snapshot`, chat, countdown, `lobby:game_started` |
| `game:{gameId}` | Players in that match | `game:state_snapshot` |

On `game:join`, the socket also joins `game:{gameId}`. Clients typically remain in `lobby:{lobbyId}` while in-game for chat and removal events.

## GameStore behavior

- **`createGame`:** passes `runesEnabled` from lobby into `GameState.config`.
- **`drawCards` / `finishDraw` / `placeMarker` / `chooseSwap`:** delegate to `@rune-race/game-engine` rune commands.
- **`roll`:** `rollTurnWithRunes` — rejects roll during `placement_phase` (`PLACEMENT_NOT_CLOSED`); may close `leave_stable_phase`; may auto-resolve single legal move.
- **`tickPlacementPhases`:** called every 1s from `index.ts` — auto-close placement at max window or when all players confirmed after min window.
- **`tickTurnTimeouts`:** same 1s interval — auto-roll after 10s idle in roll phases; auto-pick first legal move after 20s in `waiting_choice`.
- **`chooseMove`:** `chooseMoveWithRunes` — stepwise movement when runes enabled.
- **`onChange`:** emits `game:state_snapshot` via `buildClientGameSnapshot` with **`events` = delta** since the previous state.
- **`onFinished`:** emits final snapshot, then `lobbyStore.resetAfterGame`.

## LobbyStore highlights

- **2–4 players** per lobby (`LOBBY_MAX_PLAYERS = 4`, min 2 to start).
- **Join:** `lobbyId` or **8-character `joinCode`** (case-sensitive); optional password.
- **Settings:** host may set `name`, `password`, `clearPassword`, **`runesEnabled`**.
- **Start:** when every connected player is **ready** and has a color, status → `countdown` (5 seconds), then game starts automatically.
- **Host** can cancel countdown, kick, update settings, transfer host. Host receives `lobby:host_secrets` with room password for settings UI.
- **Active leave** (`lobby:leave`, kick): remove player immediately; forfeit in-game if `status === 'in_game'`; transfer host to next connected player (or first remaining); destroy lobby when empty (`lobby:closed`).
- **Accidental disconnect** (socket drop): forfeit active game immediately so others can continue; mark `connected: false`; cancel countdown; transfer host if needed; after **30s** grace (`LOBBY_DISCONNECT_GRACE_MS`) remove player from lobby (`lobby:removed` to that client). Reconnect within grace via `lobby:join` clears the timer.
- **`playerCount`** in snapshots and `GET /api/rooms` counts all seated players (including offline grace), aligned with join capacity.
- **Auth-aware joins:** if a valid account token is present, room creation and matchmaking use the authenticated account id and ignore any client-claimed id; without a token a client may not claim an account's id.

## ChatStore

- In-memory per `lobbyId`; not persisted after lobby destruction.
- System messages on join/leave/forfeit.
- Rate limit and max text length from `@rune-race/shared` (`CHAT_*` constants).

## Matchmaking

`MatchmakingQueue` runs every 1s and creates a **public** lobby when queue size and wait time match tiers in `@rune-race/shared` (`MATCHMAKING_*_SECONDS`). Remaining seats are filled with bots (`BotManager.fillBotsToLobby`). Humans get auto-assigned colors; bots are ready immediately.

| Queue size | Match when oldest wait ≥ |
|------------|--------------------------|
| 4+ | 0s (match 4) |
| 3 | 7s (match 3 + 1 bot) |
| 2 | 4s (match 2 + 2 bots) |
| 1 | 18s (solo + 3 bots) |

When a human joins a full bot-filled public room, one bot is evicted to make space. `GET /api/rooms` exposes `humanPlayerCount` and `botCount` for list UI.

Matched players receive `lobbyId` + `joinCode` via HTTP status polling; they must still `lobby:join` over Socket.IO when opening the lobby page.

## Persistence

All durable data is behind the `Storage` interface and lives in one SQLite file. Tables: `users` (identity: username, scrypt hash, guest flag, names), `profiles` (stats, coins, equipped house; `id` references `users`), `player_cosmetics`, `coin_spend_transactions`, and `game_results` (primary key `(player_id, game_id)` — what makes stats and coin rewards **idempotent** per game). Schema changes are appended to `MIGRATIONS` in `storage/schema.ts` and applied at startup (`PRAGMA user_version`); never edit a released migration.

- A purchase deducts with `UPDATE ... WHERE coins >= price` and grants the item in the same transaction.
- Player ids that never authenticated have no `users` row, so they never get a profile, stats or coins.
- Methods are synchronous; run each multi-step operation inside one `BEGIN IMMEDIATE` transaction and never `await` inside it.

## Environment

Every setting has a default; see `.env.example` and [Self-hosting](../../../docs/self-hosting.md): `PORT`, `HOST`, `DATA_DIR`, `AUTH_SECRET`, `WEB_DIST`, `TRUST_PROXY`, `CLIENT_ORIGIN`. `load-env.ts` reads the repo-root `.env` only in a source checkout (never in Docker or the portable package).
