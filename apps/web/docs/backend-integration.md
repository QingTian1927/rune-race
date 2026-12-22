# Backend integration

The web client is **wired to the live server** for lobby and online play. Local mode uses the same rules package without sockets.

## Source of truth

| Data | Authority |
|------|-----------|
| Lobby membership, ready, countdown, `runesEnabled` | Server `lobby:snapshot` |
| Game state, dice, moves, rune markers (public) | Server `game:state_snapshot` |
| Your marker card types | Server `runeView` on snapshot |
| Player id + display name | Account session (`lib/authClient.ts`) or `localStorage` via `usePlayerIdentity` |
| Lobby chat | Server `chat:*` (in-memory, lobby-scoped) |
| House skins (board) | Server `GET /api/players/:id/cosmetics` + local profile `equipped_house_id` |
| Shop catalog / inventory | Server `GET /api/shop/*` |
| Board layout in editor | Client JSON (export only in MVP) |
| Dice animation timing | Client `dicePresentation.ts` |

## HTTP (`lib/api.ts`)

| Function | Endpoint |
|----------|----------|
| `fetchPublicRooms` | `GET /api/rooms` |
| `fetchRoomById` | `GET /api/rooms/:lobbyId` |
| `createRoom` | `POST /api/rooms` |
| `resolveRoomByCode` | `GET /api/rooms/by-code/:joinCode` |
| `joinMatchmaking` | `POST /api/matchmaking/join` |
| `leaveMatchmaking` | `DELETE /api/matchmaking/leave` |
| `getMatchmakingStatus` | `GET /api/matchmaking/status?playerId=` |
| `fetchProfile` | `GET /api/profile` (Bearer token) |
| `fetchProfileById` | `GET /api/profile/:id` |
| `updateProfile` | `PATCH /api/profile` |
| `updateDisplayName` | `PATCH /api/player/display-name` |
| `fetchShopCatalog` | `GET /api/shop/catalog` |
| `fetchShopInventory` | `GET /api/shop/inventory` (Bearer token) |
| `purchaseHouse` | `POST /api/shop/purchase` |
| `equipHouse` | `PATCH /api/shop/equip` |
| `fetchPlayerCosmetics` | `GET /api/players/:id/cosmetics` |

Authenticated requests pass `Authorization: Bearer <token>` when a session exists.

Account calls live in `lib/authClient.ts` (not `api.ts`):

| Function | Endpoint |
|----------|----------|
| `createGuest` | `POST /api/auth/guest` (concurrent calls share one request) |
| `register` | `POST /api/auth/register` (with a guest session: upgrades it in place) |
| `login` | `POST /api/auth/login`, then `POST /api/auth/link-anon` with the device's guest token |
| `refreshSession` | `GET /api/auth/me` (signs out on `401`, keeps the session when offline) |
| `changePassword` | `PATCH /api/auth/password` |

The session is stored under `rune-race-session` and synced across tabs. A guest token whose merge failed because of a network error is kept under `rune-race-pending-guest` and merged on a later start.

## Socket (`lib/socket.ts`)

Singleton `io(API_BASE || undefined)` with websocket + polling. Optional `auth: { token }` in handshake. A `connect_error` of `AUTH_INVALID` makes the client revalidate its session (signing out if the server answers `401`); `authClient` disconnects the socket whenever the signed-in account changes.

### Lobby (`useLobbySocket`)

Emit: `lobby:join`, `lobby:set_color`, `lobby:ready`, `lobby:unready`, `lobby:leave`, host actions, `lobby:sync_request`.

Listen: `lobby:snapshot`, `lobby:host_secrets` (host), `lobby:start_countdown`, `lobby:start_countdown_cancelled`, `lobby:game_started`, `lobby:error`, `lobby:closed`, `lobby:kicked`, `lobby:removed`.

**Leave behavior (client):**

- **Rời phòng** / **← Trang chủ** on `LobbyPage` → `emitLeaveLobby` then navigate to `/play`.
- **Rời game** on `OnlineGamePage` → same (`lobby:leave` removes from lobby and forfeits match), then `/play`.
- **Lobby → game** navigation sets `rune-race-lobby-retain` so unmount does **not** auto-leave (player stays in lobby for Back link + chat).
- Do **not** call `lobby:leave` on hook unmount — avoids React StrictMode destroying rooms in dev.

Optional `onRemoved` callback redirects to `/play` on `lobby:closed` / `lobby:kicked` / `lobby:removed`.

### Chat (`useRoomChat`)

Emit: `chat:send`, `chat:sync_request`.

Listen: `chat:history`, `chat:message`, `chat:error`.

Works in lobby and in-game (same `lobbyId`). `OnlineGamePage` passes `RoomChatPanel` into `GameView`.

### Game (`useGameSocket`)

Emit: `game:join`, `game:draw_cards`, `game:finish_draw`, `game:place_marker`, `game:confirm_placement_ready`, `game:use_leave_stable`, `game:select_honesty_reward`, `game:roll`, `game:choose_move`, `game:choose_swap`, `game:sync_request`.

Listen: `game:connected`, `game:state_snapshot`, `game:error`.

**Snapshots:** `ClientGameSnapshot` — apply `state` via `applyAuthoritativeState(state, { deltaEvents: payload.events })`; store `runeView` separately for tooltips. Treat `events` as **delta** during play; full list on join/sync.

While in a match, the hook re-emits `lobby:join` so the socket stays in the lobby room for chat and removal events.

## Player identity

- **Guest:** `rune-race-player-id` (`anon-{uuid}`) + `rune-race-player-name` in `localStorage` (`lib/playerSession.ts`).
- **Account (guest or registered):** `usePlayerIdentity()` prefers the authenticated account id and profile display name; passes `accessToken` to HTTP and socket. Going online creates a guest account lazily (`ensureOnlineSession`).

UUID generation uses `randomUUID` → `getRandomValues` → `Math.random` fallback for **HTTP LAN** (non-secure context).

## House cosmetics

- **Shop:** `/shop` — purchase and equip skins; prices from `HOUSE_CATALOG` in `@rune-race/shared`.
- **Profile:** `equipped_house_id` on profile rows; shown on `ProfileViewPage`.
- **Board:** `GameView` → `usePlayerHouseSkins` → `BoardPieces` / `HouseModel` on each player's home tile.
- **Assets:** optional GLB per skin × color under `public/assets/models/houses/` (see README there). Until `hasGlbAsset` is true, procedural placeholders are used.

## Presentation vs authority

Online rolls may include move resolution in one snapshot. The client:

1. Detects `dice_roll` in delta + version bump.
2. Gates UI (~3s): no token animation, no move arrows, no roll button.
3. Applies pending state after animation.

Do not defer turn separately from tokens (causes desync); use `createGatedDisplayState` in `dicePresentation.ts`.

Rune marker animations follow the same delta cursor as `tokenMotion.ts` (`token_stepped`, `marker_triggered`, etc.).

## UI permissions (online)

`OnlineGamePage` passes to `GameView`:

| Input | Rule |
|-------|------|
| `canRoll` | `turn.currentPlayerId === playerId` + phase in `waiting_roll` / `leave_stable_phase` + `!isPresentingDice` + `status === 'playing'` |
| `localPlayerId` | Move-selection arrows only for this client's pawns when `waiting_choice` with multiple moves |
| `isPresentingDice` | From `useGameSocket` / `usePresentationGameState`; freezes tokens and delays HUD turn/finish panels |
| Rune draw | Active player only during `waiting_draw` |
| Rune place | Any player with cards in hand during `placement_phase`, until that player confirms |
| Placement confirm | Any player during `placement_phase` via `game:confirm_placement_ready`; after confirm, client locks hand/deck and server rejects further place/draw for that player |
| Turn timeouts | Server `tickTurnTimeouts`: auto-roll **10s**, auto-first-move **20s**; client `PhaseCountdownBar` mirrors for active player |

Opponents see board updates from snapshots but not selection arrows, roll button, or your marker card types.

**HUD vs server**

The server does not drive HUD text or layout. Clients derive:

- Finish order from `token_finished` events in snapshot history
- Current turn label from `turn.currentPlayerId` (display delayed after animations)
- Turn banner from local turn ownership + phase (`waiting_choice` vs `waiting_roll` vs rune phases)
- Hand UI from `state.rune.players[localPlayerId]` + `runeView`

There is no socket field for “show move list”; multiple moves are chosen via `game:choose_move` after the player picks a pawn on the board.

## Environment

| Variable | Meaning |
|----------|---------|
| `VITE_API_URL` | API + socket base. **Leave empty**: the server serves the web app, so the browser uses the same origin (and Vite proxies in dev). A fixed host here breaks access from other devices. |
| `VITE_SITE_URL` | Optional public origin for canonical links / Open Graph (build-time). Unset for a private server. |

Place variables in the **repo root** `.env` (see `.env.example`). Vite `envDir` points at the monorepo root so one file serves web and server in local dev.

**Server-only** (same `.env` file, no `VITE_` prefix): `PORT`, `HOST`, `DATA_DIR`, `AUTH_SECRET`, `WEB_DIST`, `TRUST_PROXY`, `CLIENT_ORIGIN` — see [Self-hosting](../../../docs/self-hosting.md).

### LAN checklist

1. Production: `pnpm start`; other devices open the `http://<host-ip>:3000` address the server prints.
2. Development: `pnpm dev:host`; other devices open `http://<host-ip>:5173`.
4. If socket fails cross-origin, set `VITE_API_URL` to `http://<host-ip>:3000`.

## Shared protocol

Extend only via `packages/shared`:

- `src/protocol/events.ts`
- `src/schemas/events.ts`
- `src/types/lobby.ts`, `src/types/game.ts`, `src/types/rune.ts`

Then update [protocol-reference](./protocol-reference.md) and [server socket contract](../../server/docs/socket-contract.md).

## Minimal checklist for new client features

1. Add intent to shared `ClientToServerEvents` + Zod schema.
2. Implement handler in `apps/server/src/socket/handlers.ts`.
3. Add hook method or page handler in `apps/web`.
4. Map snapshot fields in `GameView` / `BoardPieces` if visual.

Avoid socket calls inside Three.js leaf components unless the interaction is purely local.
