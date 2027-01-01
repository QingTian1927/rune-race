# Runtime flow

## Boot

1. `main.tsx` → `App` router.
2. `App` registers `useUiSoundEffects()` — UI click/hover SFX on all routes (unlocks audio on first gesture).
3. `AuthProvider` restores the stored account session (`rune-race-session`) and revalidates it with `GET /api/auth/me` in the background.
4. User opens **`/play`** (`PlayPage`) for rooms/matchmaking, or **`/shop`** for house cosmetics.
5. `PlayPage` uses `usePlayerIdentity()` to derive the active player id and display name.
6. User creates/joins room → `/lobby/:lobbyId` or matchmaking → lobby.

## Lobby flow (`LobbyPage`)

1. `useLobbySocket` connects; emits `lobby:join` (password from router state if any).
2. UI renders `LobbySnapshot`: players, colors, ready, countdown.
3. Host: kick, settings, cancel countdown, transfer host.
4. All ready → server countdown 5s → `lobby:game_started`.
5. Navigate to `/game/:gameId`; `retainLobbyOnUnmount` keeps lobby membership; `sessionStorage` stores `rune-race-lobby-id` for Back.

**Leaving:** use **Rời phòng** or **← Trang chủ** (both emit `lobby:leave` and navigate to `/play`). Accidental tab close → server disconnect grace (30s) then removal.

## Online game flow (`OnlineGamePage`)

1. `useGameSocket(gameId, playerId, accessToken, lobbyPresence)` → `game:join` on connect; re-joins lobby for chat/removal.
2. **Back** → `/lobby/:lobbyId` when `rune-race-lobby-id` is in `sessionStorage`, otherwise `/play`.
3. **Rời game** → `lobby:leave` + navigate to `/play` (forfeit + leave lobby).
4. Listens for `lobby:closed` / `lobby:kicked` / `lobby:removed` to redirect to `/play` if removed while in match.
5. `GameView` receives display state from presentation hook + `runeView` for marker tooltips; `usePlayerHouseSkins` loads equipped homes for all seated players.
6. **Rune turn (when enabled):** active player draws → all players place during `placement_phase` (confirm when done; confirmed players cannot place or draw until window closes) → optional leave-stable → active player rolls — see [Rune system](./rune-system.md). Roll is hidden until placement ends.
7. **Roll:** if `canRoll` → `game:roll`. After **10s** idle in roll phases, client and server auto-roll; countdown bar shown for active player.
8. Server snapshot with delta `dice_roll` (+ maybe `token_moved` / `token_stepped` if auto-resolved):
   - Increment `rollTrigger` → `DiceShaker` animates.
   - Tokens frozen until animation completes.
9. **Choice:** if `waiting_choice` and multiple moves and `localPlayerId === currentPlayerId` → arrows on **my** pawns only → `game:choose_move`. After **20s** idle, client and server auto-pick the first legal move; `PhaseCountdownBar` shows remaining time.
10. **Swap:** if `waiting_swap_choice` → pick target pawn → `game:choose_swap`.
11. **Finished:** `GameState.status === 'finished'`; finish-order HUD updates after token animations (see [HUD timing](#hud-timing)).
12. **Chat:** `RoomChatPanel` via `useRoomChat` (same lobby id in `sessionStorage`).

## Local game flow

Local/offline play is not exposed as a dedicated route in the current app shell. Engine-only testing can still use `@rune-race/game-engine` directly in dev.

## Shop flow (`ShopPage`)

1. Navigate to `/shop` (header **Cửa hàng** or profile link).
2. Load catalog (`GET /api/shop/catalog`) and, when signed in, inventory (`GET /api/shop/inventory`).
3. Preview selected skin + player color in `HousePreviewCanvas`.
4. **Purchase** spends coins; **Equip** updates `equipped_house_id` (visible on profile and on your home tile in the next online game).
5. Back link returns to `/play`.

## Dice presentation timeline

From `dicePresentation.ts`:

| Phase | Duration |
|-------|----------|
| appearing | 0.22s |
| shaking | 1.1s |
| lifting | 0.42s |
| revealing | 0.22s |
| bucket hold | 1.0s |
| **Total gate** | ~2.96s |

**SFX during presentation** (client-only, see [Audio](./audio.md)):

| Phase start (approx.) | Sound |
|-----------------------|-------|
| shaking (~0.22s) | `game.diceShake` |
| revealing (~1.74s) | `game.jackpot` if result is 6 |

After gate: apply full snapshot; `BoardPieces` processes delta `token_moved` / `token_captured`.

## Token animation

- `getDeltaEventsSinceVersion` — only new events when `version` bumps.
- First snapshot after join: skip replaying full history.
- During `freezeTokenAnimations`: do not advance version cursor or animate.
- With runes enabled, movement may emit `token_stepped` per cell (marker triggers) before final `token_moved`.
- `token_moved.details.path` may include `motion: 'teleport'` waypoints for ADVANCE/BACK bursts. Each teleport waypoint is one animation segment (disappear → appear); chains play per link.
- Dice steps use arc motion (~300ms per segment). Capture plays `game.kill` on `capture_hit` when `token_captured` fires (final dice landing or teleport burst landing).

## Game rules (display / testing)

Aligned with `@rune-race/game-engine`:

- Spawn on **1** or **6**
- Extra turn on **6**
- **4** tokens per player in classic mode; **2** in rune mode
- Finish rank when all of a player's tokens are in the final zone
- Game ends when **all but one** player have finished
- Finished players skipped in turn order

## HUD timing

The HUD separates **authoritative** game state (rolls, banners, `canRoll`) from **displayed** profile panels (current turn, finish order).

### Authoritative (immediate)

- `isMyTurn` for banner eligibility uses `gameState.turn.currentPlayerId === localPlayer.id`.
- Roll button hides as soon as the player clicks roll.
- `isPresentingDice` blocks roll/choose emits via `useGameSocket`.

### Delayed display (current turn + finish order)

`GameView` keeps `displayedTurnPlayerId` and `displayedFinishOrderIds`:

1. On snapshot version bump, inspect **delta** events (same cursor pattern as `tokenMotion.ts`).
2. While `isPresentingDice` is true (dice shaker gate), **do not** update these panels.
3. If delta includes `token_moved` / `token_captured`, wait ~`pathLength × 300ms` (+ capture buffer) then commit UI.
4. Otherwise commit immediately.

This prevents the “current turn” chip and finish list from jumping ahead of pawn animations.

### Banner + roll button after roll

Rough sequence when the local player rolls:

1. Click roll → roll button hidden.
2. `isPresentingDice` true → dice animation (~2.96s); tokens frozen.
3. Full snapshot applied → token motion runs from delta.
4. If still local turn: `YourTurnBanner` may show (e.g. `HÃY CHỌN NƯỚC ĐI` when multiple legal moves, or `ĐẾN LƯỢT CỦA BẠN` when turn starts).
5. After presentation, roll button can reappear after a **1s** buffer if `canRoll` is still true.

When turn advances to the local player via `turn_advanced`, banner timing waits for the last move animation duration before showing.

## Camera / editor

- Default: `OrbitControls` on gameplay viewport; FOV **28**, orbit distance **5.0–7.2** (see `BoardScene` `CAMERA_CONFIG`).
- Editor active + mouse mode `draw`: controls locked for layout editing.
- Editor data loaded from `data/board-layout.json` in `GameView` (does not override server board).

## Reconnect

- Refresh on lobby: re-emit `lobby:join` or `lobby:sync_request`.
- Refresh in game: `game:join` + `game:sync_request` if needed.

## Auth / profile / shop flow

1. A guest account is created lazily the first time the player goes online (create/join a room, matchmaking).
2. `ProfileEditPage` needs a session; without one it shows a sign-in prompt.
3. `ProfileViewPage` loads public profile data by id (coins, equipped house name).
4. `AuthSignupPage` registers with the guest's token, which upgrades the guest to a registered account in place (same id, coins and items).
5. `AuthLoginPage` signs in to an existing account and folds the device's guest into it.
6. `ShopPage` requires a session (guest or registered) to purchase or equip; catalog preview is public.
