# Overview

Rune Race uses a **server-authoritative** model: lobbies for match setup, then a separate **game session** with per-client snapshots over Socket.IO.

## High-level flow

1. Client opens Socket.IO to the server (same origin or proxied `/socket.io`); the account token goes in the handshake `auth`.
2. **Lobby:** client emits `lobby:join` (by `lobbyId` or `joinCode`), receives `lobby:snapshot`.
3. Players pick **color**, toggle **ready**. Host may toggle **runesEnabled**. When all ready → **5s countdown** → game starts.
4. Server emits `lobby:game_started` with `gameId`; clients navigate to `/game/:gameId` and emit `game:join`.
5. **Rune gameplay (when enabled):** draw cards → simultaneous placement (confirm + 5–30s window) → optional leave-stable → roll → move with stepwise marker triggers and per-link teleport animation; see [Rune system](./rune-system.md).
6. **Classic flow:** `game:roll` and `game:choose_move`; each accepted action broadcasts `game:state_snapshot`.
7. **Chat:** lobby-scoped messages via `chat:*` (persisted in memory for the room lifetime).
8. **Auth/profile:** local accounts (guest, or username + password) stored in SQLite; public profiles of registered accounts viewable by id.
9. **Coins & cosmetics:** online matches award coins (once per player per game) to `profiles.coins`; players spend coins in the house shop (`/api/shop/*`) to unlock skins and equip one on their profile (`equipped_house_id`). Other clients load equipped skins via `GET /api/players/:id/cosmetics` for board home tiles.
10. Game ends when `status === 'finished'`; lobby resets for a new match.

## HTTP vs Socket

| Concern | HTTP | Socket |
|---------|------|--------|
| List/create rooms | `GET/POST /api/rooms` | — |
| Room by id / join code | `GET /api/rooms/:lobbyId`, `by-code/:joinCode` | — |
| Matchmaking queue | `POST/GET/DELETE /api/matchmaking/*` | — |
| Accounts | `POST /api/auth/guest|register|login`, `GET /api/auth/me`, `PATCH /api/auth/password`, `POST /api/auth/link-anon` | `auth` token in handshake |
| Profile | `GET/PATCH /api/profile`, `GET /api/profile/:id`, `PATCH /api/player/display-name` | — |
| House shop | `GET /api/shop/catalog`, `GET /api/shop/inventory`, `POST /api/shop/purchase`, `PATCH /api/shop/equip`, `GET /api/players/:id/cosmetics` | — |
| Lobby state & ready | — | `lobby:*` |
| Chat | — | `chat:*` |
| Gameplay + runes | — | `game:*` |

## Important rules

- **2–4 players** per game.
- **Spawn** only on dice **1** or **6** (see [Game model](./game-model.md)).
- **Extra turn** when the active player rolls **6** (after resolving the move); bonus turns skip rune draw/placement.
- **Single legal move** after roll: server auto-resolves in one snapshot.
- **Multiple legal moves:** turn stays in `waiting_choice` until `game:choose_move` (or server auto-picks first move after **20s** idle).
- **Idle roll:** server auto-rolls after **10s** in `waiting_roll` or `leave_stable_phase` (`GameStore.tickTurnTimeouts`, 1s tick).
- **Runes:** host can disable via lobby setting; when enabled, normal turns include draw + placement before roll.
- **Tokens:** classic mode = **4** horses per player; rune mode = **2** (`tokensPerPlayer(runesEnabled)`).
- **Finish:** a player is ranked when **all** of their tokens are in the final zone (`in_home_lane` or `finished`).
- **Game end:** when **all but one** player have finished (`finishedCount >= playerCount - 1`).
- **Auth:** when present, the socket handshake token is verified (HMAC signature, expiry, and that the account still exists) and binds the socket to that user id; an invalid token fails the handshake with `AUTH_INVALID`. A socket without a token may not use an account's player id.
- Clients must **not** mutate authoritative state; use snapshots + delta `events` for animation only.
- **Marker secrets:** server strips `cardType` / `realPlacerId` from broadcast state; per-viewer `runeView` exposes only the viewer's own markers.
- **Client HUD** (turn panels, banners, roll button, hand UI) is derived locally; see [Client integration](./client-integration.md#client-hud-reference).
- **Client audio** (UI and gameplay SFX, master volume) is presentation-only; no server contract — see [Web audio](../../web/docs/audio.md).

## Shared contracts

Import from `@rune-race/shared`:

- `ClientToServerEvents`, `ServerToClientEvents`
- `LobbySnapshot`, `GameState`, `ClientGameSnapshot`, `GameEvent`, `LegalMove`, `Turn`
- `RuneGameState`, `RuneClientView`, `RUNE_CARD_DEFINITIONS`
- `HOUSE_CATALOG`, `HouseSkinId`, `getHouseModelPath` (cosmetics)
- `validateCommand` (Zod per event name)
- Lobby constants: `LOBBY_START_COUNTDOWN_SECONDS`, `MATCHMAKING_TIER_*`, etc.

## Health

- `GET /health` — liveness `{ status, timestamp, readiness }` (Docker `HEALTHCHECK`, load balancers)
- `GET /ready` — readiness `{ status, checks }`; `?detail=admin` for operator metrics
- `GET /` — the web app (or a status message when there is no web build)
