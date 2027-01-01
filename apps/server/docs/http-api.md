# HTTP API

## Base URL

Development: `http://localhost:3000`

In production the server also serves the built web app, so the browser uses the same origin for the page, `/api` and `/socket.io` (`VITE_API_URL` stays empty). In development the Vite dev server proxies `/api` and `/socket.io` to port 3000.

Authenticated routes expect `Authorization: Bearer <token>`, the token returned by `/api/auth/guest`, `/register`, `/login` or `/me` (see [Accounts & auth](#accounts--auth)).

## Routes

### `GET /` and client routes

When `apps/web/dist` (or `WEB_DIST`) exists, `GET /` and every other browser route (`/play`, `/lobby/:id`, `/about`...) return the web app: prerendered pages for their own route, `index.html` for the rest. Missing files, unknown `/api/*` paths and non-GET requests return `404` JSON.

Without a web build, `GET /` returns the server status instead:

```json
{ "message": "Rune Race Server", "status": "running" }
```

### `GET /health`

Liveness probe (always `200` while the process is running).

```json
{
  "status": "ok",
  "timestamp": "2026-05-21T12:00:00.000Z",
  "readiness": "/ready"
}
```

### `GET /ready`

Readiness probe for clients (marketing badge, incident banners) and operators.

- `200` when `status` is `ready` or `degraded`
- `503` when `status` is `down` (a critical dependency failed)

**Public response** (default):

```json
{
  "status": "ready",
  "timestamp": "2026-05-21T12:00:00.000Z",
  "checks": {
    "api": { "status": "ok" },
    "socket": { "status": "ok" },
    "database": { "status": "ok" }
  }
}
```

`status` values: `ready` | `degraded` | `down`.  
Per-check `status`: `ok` | `warn` | `fail` | `skipped`.

**Operator detail** — `GET /ready?detail=admin` adds latency, messages, uptime, live counters, and dependency flags (no authentication):

```json
{
  "status": "ready",
  "timestamp": "2026-05-21T12:00:00.000Z",
  "uptimeSeconds": 3600,
  "nodeEnv": "production",
  "checks": {
    "api": { "status": "ok", "critical": true, "latencyMs": 0 },
    "socket": { "status": "ok", "critical": true, "latencyMs": 0 },
    "database": { "status": "ok", "critical": true, "latencyMs": 1 }
  },
  "metrics": {
    "activeLobbies": 3,
    "activeGames": 1,
    "connectedSockets": 12,
    "matchmakingQueueSize": 0
  },
  "dependencies": {
    "corsRestricted": false
  }
}
```

Checks:

| Check | Critical | Description |
| --- | --- | --- |
| `api` | yes | HTTP server responding |
| `socket` | yes | Socket.IO attached and HTTP server listening |
| `database` | yes | SQLite answers a `SELECT 1` (accounts, coins and items live there); a slow answer (>= 2 s) is `warn` |

A failed critical check produces `down` (`503`); a `warn` produces `degraded`.

### `GET /api/rooms`

Public lobby list (visibility `public`, status `lobby` or `countdown`).

```json
{
  "rooms": [
    {
      "lobbyId": "uuid",
      "joinCode": "Ab12Cd34",
      "name": "My room",
      "playerCount": 2,
      "maxPlayers": 4,
      "hasPassword": false,
      "status": "lobby"
    }
  ]
}
```

### `GET /api/rooms/by-code/:joinCode`

Resolve **8-character case-sensitive** join code → lobby metadata. `404` if not found.

```json
{
  "lobbyId": "uuid",
  "joinCode": "Ab12Cd34",
  "name": "My room",
  "playerCount": 1,
  "maxPlayers": 4,
  "hasPassword": true,
  "status": "lobby"
}
```

### `GET /api/rooms/:lobbyId`

Fetch a single lobby list entry by id. `404` if not found or not listable.

### `POST /api/rooms`

Create a lobby; creator is host.

**Body:**

```json
{
  "playerId": "anon-optional-uuid",
  "playerName": "Player",
  "name": "Optional room name",
  "password": "optional",
  "visibility": "public"
}
```

**Response:**

```json
{
  "lobbyId": "uuid",
  "joinCode": "Ab12Cd34",
  "playerId": "anon-..."
}
```

Client should then `lobby:join` over Socket.IO with the same `playerId`.

### Matchmaking

#### `POST /api/matchmaking/join`

Enqueue for auto-match. Creates a **public** lobby when matched.

**Body:** `{ "playerId": "...", "playerName": "..." }`

**Response (queued):**

```json
{
  "status": "queued",
  "waitedSeconds": 12,
  "queueSize": 3
}
```

**Response (matched):**

```json
{
  "status": "matched",
  "waitedSeconds": 0,
  "queueSize": 0,
  "lobbyId": "uuid",
  "joinCode": "Ab12Cd34"
}
```

#### `DELETE /api/matchmaking/leave`

**Body:** `{ "playerId": "..." }` → `{ "status": "left" }`

#### `GET /api/matchmaking/status?playerId=...`

Poll queue/match state (same shape as join response).

### Accounts & auth

Accounts are local to this server (SQLite). There is no email, OAuth or password recovery (the host runs `pnpm reset-password`, see [self-hosting](../../../docs/self-hosting.md)).

Guest, register, login and `me` all return the same session:

```json
{
  "token": "<signed token>",
  "user": { "id": "uuid", "username": "alice", "isAnon": false, "displayName": "Alice" }
}
```

`username` is `null` for guests. Errors are `{ "error": "...", "code": "..." }` with codes such as `USERNAME_TAKEN`, `INVALID_USERNAME`, `INVALID_PASSWORD`, `INVALID_CREDENTIALS`, `ALREADY_SIGNED_IN`, `RATE_LIMITED` (with a `Retry-After` header). Usernames are 3-20 characters of `[A-Za-z0-9_.-]`, unique case-insensitively; passwords are 8-128 characters.

Tokens are HMAC-signed. **Guest tokens never expire** (a guest has no password, so an expired token would orphan their coins and items); registered tokens last 30 days and `GET /api/auth/me` issues a fresh one.

#### `POST /api/auth/guest`

Body `{ "displayName"?: string }`. Creates a guest account (`201`). Called with a valid token it returns that account (`200`) instead of creating another. Rate limited per IP.

#### `POST /api/auth/register`

Body `{ "username", "password", "displayName"?, "fullName"?, "phone"? }`. With a guest token in `Authorization` the guest is **upgraded in place**: same id, coins, items and display name. With a registered token: `409 ALREADY_SIGNED_IN`. A display name is never taken from the username.

#### `POST /api/auth/login`

Body `{ "username", "password" }`. Unknown user and wrong password answer identically (`401 INVALID_CREDENTIALS`). Rate limited per IP and per account.

#### `GET /api/auth/me`

Current account plus a refreshed token. `401` if the token is invalid, expired, or the account no longer exists.

#### `PATCH /api/auth/password`

Registered accounts only. Body `{ "currentPassword", "newPassword" }`. Existing tokens stay valid until they expire.

#### `POST /api/auth/link-anon`

For logging into an existing account on a device that already has a guest session. Authenticated as the account; body `{ "anonToken": "<the guest's token>" }`. The guest is proven by its own token, never by its (public) id, and only guest accounts can be merged. Stats, coins, items and play time move to the account and the guest is deleted.

Response: `{ "merged": boolean, "profile": Profile }`. Afterwards the client should reconnect its socket with the account's token.

### Profile

#### `GET /api/profile`

Authenticated user's full profile (includes phone and `equipped_house_id`). `401` if no valid token.

#### `GET /api/profile/:id`

Public profile by user id of a **registered** account (no phone, no username). Includes `equipped_house_id` for house cosmetics display. Guests have no public profile (`404`).

#### `PATCH /api/profile`

Update own profile fields: `displayName`, and (registered accounts only) `bio`, `avatarEmoji`, `phone`.

#### `PATCH /api/player/display-name`

Update display name only: `{ "displayName": "..." }`.

### Shop (house cosmetics)

Catalog and pricing live in `@rune-race/shared` (`HOUSE_CATALOG`). A purchase runs in one SQLite transaction: it checks ownership, deducts coins only if the balance covers the price, grants the item in `player_cosmetics` and logs it in `coin_spend_transactions`.

#### `GET /api/shop/catalog`

Public house skin list (no auth).

```json
{
  "houses": [
    {
      "id": "house_default",
      "name": "Nhà cổ điển",
      "description": "...",
      "price": 0,
      "sortOrder": 0,
      "hasGlbAsset": false
    }
  ]
}
```

Skin ids: `house_default` (free), `house_cottage` (1000 coins), `house_villa` (2500), `house_manor` (5000).

#### `GET /api/shop/inventory`

Authenticated inventory. `401` if no valid token.

```json
{
  "coins": 1200,
  "equippedHouseId": "house_default",
  "ownedHouseIds": ["house_default", "house_cottage"]
}
```

`house_default` is always included in `ownedHouseIds`. Works for registered accounts and guests.

#### `POST /api/shop/purchase`

**Body:** `{ "houseId": "house_cottage" }`

Debits coins, inserts `player_cosmetics`, logs `coin_spend_transactions`. Does **not** auto-equip.

**Response:** same shape as inventory plus `purchasedHouseId`.

| Status | Meaning |
| --- | --- |
| `400` | Invalid id or default house |
| `402` | Insufficient coins (`error`, `required`, `balance`) |
| `409` | Already owned |

#### `PATCH /api/shop/equip`

**Body:** `{ "houseId": "house_cottage" }`

Updates `profiles.equipped_house_id`. `403` if not owned.

**Response:** inventory shape (updated `equippedHouseId`).

#### `GET /api/players/:id/cosmetics`

Public equipped house for board rendering (no auth).

```json
{ "equippedHouseId": "house_villa" }
```

Returns `house_default` when profile is missing or id is invalid.

### `POST /dev/create-room` (deprecated)

Legacy helper; prefer `POST /api/rooms`. Returns `lobbyId`, `joinCode`.

## Notes

- HTTP does not join the socket room; always follow with `lobby:join`.
- Player ids are **public** (lobby snapshots broadcast them), so knowing an id proves nothing. An authenticated request or socket always acts as its own account. An unauthenticated one may only use ids that do not belong to an account (such as local `anon-{uuid}` ids); claiming an account's id is `403`.
- Passwords are hashed server-side; never returned in list responses (host receives plaintext via `lobby:host_secrets` on socket).
