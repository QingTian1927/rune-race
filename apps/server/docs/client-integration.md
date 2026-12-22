# Client integration

How the **web app** (`apps/web`) connects to this server today.

## Routes

| Path | Page | Socket / HTTP |
|------|------|----------------|
| `/` | `LandingPage` | Marketing (static) |
| `/play` | `PlayPage` | HTTP rooms + matchmaking |
| `/guide` | `GuidePage` | Static |
| `/auth/login` | `AuthLoginPage` | `POST /api/auth/login` (username + password) |
| `/auth/signup` | `AuthSignupPage` | `POST /api/auth/register` (upgrades the current guest in place) |
| `/profile/:profileId` | `ProfileViewPage` | Public profile fetch |
| `/profile/edit` | `ProfileEditPage` | Authenticated profile update + password change |
| `/shop` | `ShopPage` | Shop catalog + inventory + purchase/equip |
| `/lobby/:lobbyId` | `LobbyPage` | `lobby:*` |
| `/game/:gameId` | `OnlineGamePage` | `game:*`, `chat:*`, re-joins `lobby:*` |

## Client modules

| File | Role |
|------|------|
| `lib/api.ts` | `fetch` wrappers for `/api/rooms`, matchmaking, profile, shop |
| `lib/socket.ts` | Singleton `socket.io-client` + account token handshake; reports `AUTH_INVALID` |
| `lib/authClient.ts` | Session (`rune-race-session` in `localStorage`, synced across tabs): guest, register, login, refresh, password, guest→account merge |
| `hooks/useAuth.tsx` | Session state via `useSyncExternalStore`; `signUp` / `signIn` / `signOut` |
| `hooks/usePlayerIdentity.ts` | Player id/name derived from the session or local guest storage |
| `lib/playerSession.ts` | Guest `playerId` + display name in `localStorage` |
| `hooks/useLobbySocket.ts` | Lobby snapshot + commands + `lobby:host_secrets` |
| `hooks/useGameSocket.ts` | Game snapshots + roll/choose + rune commands + `runeView` |
| `hooks/useRoomChat.ts` | Lobby chat |
| `hooks/usePresentationGameState.ts` | Dice animation gate before applying moves |
| `hooks/useUiSoundEffects.ts` | Global UI click / hover SFX (all routes) |
| `hooks/useAudioSettings.ts` | Persisted master volume (`rune-race-audio-volume`) |
| `hooks/usePlayerHouseSkins.ts` | Fetches `GET /api/players/:id/cosmetics` for board home tiles |
| `lib/audio/audioManager.ts` | Client-only SFX playback (no server involvement) |

In-app back links from lobby, profile, and game (when no lobby) navigate to **`/play`**, not the marketing homepage `/`.

## Suggested UI states

- `disconnected` / `connecting`
- `signed_in` / `guest` (from `useAuth`)
- `lobby` | `countdown` | `in_game` (from `LobbySnapshot.status`)
- `playing` | `finished` (from `GameState.status`)
- Rune phases: `waiting_draw` | `placement_phase` | `leave_stable_phase` | `waiting_roll` | `waiting_choice` | `waiting_swap_choice`
- `error` (from `lobby:error` / `game:error` / `chat:error`)

## Minimal socket sequence (online)

1. `POST /api/rooms` or join via code → navigate to `/lobby/:lobbyId`.
2. Connect socket; `lobby:join` with `playerId`, `playerName`, `lobbyId` or `joinCode`.
   - If a session exists, the socket sends `auth: { token }` in the handshake. Changing the signed-in account disconnects the socket so the next one authenticates as the new account.
3. `lobby:set_color`, `lobby:ready` until countdown → `lobby:game_started`.
4. `sessionStorage.setItem('rune-race-lobby-id', lobbyId)`; navigate to `/game/:gameId`.
5. `game:join`; render from `game:state_snapshot` + `runeView`.
6. **Rune turn:** draw → place markers (confirm when done — locks that player's hand/deck until placement closes) → optional leave-stable → roll (see [Rune system](./rune-system.md)). Roll blocked until placement closes.
7. On roll snapshot with `dice_roll` in delta: run dice animation (~3s), then apply full state (see web `lib/dicePresentation.ts`).
8. If `waiting_choice` and multiple moves: show 3D selection arrows **only for `localPlayerId`**. Send `game:choose_move` with chosen `moveId`.
9. If `waiting_swap_choice`: select swap target → `game:choose_swap`.
10. `game:roll` / rune commands only when phase and player id allow.
11. **Turn timeouts:** server auto-rolls after **10s** in roll phases and auto-picks the first legal move after **20s** in `waiting_choice` (2+ moves). Client mirrors countdown in `PhaseCountdownBar` for the active player.
12. **Chat:** `chat:sync_request` on connect; `chat:send` from in-game panel.
13. **HUD timing (client-only):** current-turn and finish-order panels update after dice/token animations.
14. **Audio (client-only):** SFX are driven by presentation (dice phases, pawn impacts, UI). Master volume is stored in `localStorage`; no socket events. See [Web audio](../../web/docs/audio.md).

## Profile flow

1. Going online (create/join a room, matchmaking) creates a guest account lazily with `POST /api/auth/guest`; the session is kept in `localStorage`.
2. `AuthSignupPage` registers with the guest's token, which upgrades the guest in place (same id, coins and items).
3. `AuthLoginPage` logs into an existing account; if the device has a guest session, the client then calls `POST /api/auth/link-anon` with the guest's token to fold it in.
4. `ProfileEditPage` loads the authenticated profile with `GET /api/profile` and changes the password with `PATCH /api/auth/password`.
5. `ProfileViewPage` fetches public data with `GET /api/profile/:id` (shows equipped house name and coin balance).

## Shop flow (house cosmetics)

1. Open `/shop` from the header **Cửa hàng** link or from your profile (**Cửa hàng nhà**).
2. `GET /api/shop/catalog` loads skin definitions; authenticated users also call `GET /api/shop/inventory`.
3. **Purchase** (`POST /api/shop/purchase`) spends coins; **Equip** (`PATCH /api/shop/equip`) updates `equipped_house_id`.
4. In online games, `GameView` uses `usePlayerHouseSkins` to fetch each human player's `equippedHouseId` and renders the matching model on their **home** tile (`BoardPieces` → `HouseModel`). Bots always use `house_default`.
5. GLB assets are optional per skin (`hasGlbAsset` in catalog); until then the client renders procedural placeholders. See `apps/web/public/assets/models/houses/README.md`.

## LAN / second device

1. Production: `pnpm start`, then other devices open `http://<host-lan-ip>:3000` (printed at startup). The server serves the page, the API and Socket.IO from one origin; keep `VITE_API_URL` empty.
2. Development: `pnpm dev:host`, then open `http://<host-lan-ip>:5173` (Vite proxies `/api` and `/socket.io` to the server).

**Note:** `crypto.randomUUID` requires HTTPS or localhost. The client falls back to `getRandomValues` on plain HTTP LAN (see `playerSession.ts`).

## Reconnect

- Lobby: `lobby:sync_request`
- Game: `game:sync_request`
- Chat: `chat:sync_request`

## What not to do

- Do not treat client-derived legal moves as truth online.
- Do not infer opponent marker card types from `state.rune.markers` — use `runeView` for your markers only.
- Do not animate token moves from full `events` history on every snapshot — use delta + `tokenMotion.ts` version cursor.
- Do not show opponent move-selection arrows to all clients — pass `localPlayerId` into `GameView`.
- Do not add server events for HUD-only concerns unless the gameplay contract changes.
- Do not add server events or snapshots for sound effects — the client plays SFX from delta `events` and local UI interaction only.
- Do not treat a player id as proof of identity: ids are public. Ownership comes from the authenticated token only.

## Client HUD (reference)

The web client documents the overlay in [Web architecture — GameView](../../web/docs/architecture.md#gameview), [Runtime flow — HUD timing](../../web/docs/runtime-flow.md#hud-timing), and [Rune system (client)](../../web/docs/rune-system.md). **Audio** is also client-only — [Web audio](../../web/docs/audio.md). Server behavior is unchanged; snapshots + delta `events` + `runeView` remain the only gameplay inputs.

## Related web docs

- [Web architecture](../../web/docs/architecture.md)
- [Web audio](../../web/docs/audio.md)
- [Backend integration (web)](../../web/docs/backend-integration.md)
- [Protocol reference (web)](../../web/docs/protocol-reference.md)
