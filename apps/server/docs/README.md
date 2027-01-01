# Server documentation

Backend contract for **Rune Race** — lobby, matchmaking, local accounts and profiles (SQLite), coin shop (house cosmetics), lobby chat, rune gameplay, and authoritative multiplayer. To run it yourself, see [Self-hosting](../../../docs/self-hosting.md).

## Read first

1. [Overview](./overview.md) — end-to-end flow
2. [Architecture](./architecture.md) — modules and packages
3. [HTTP API](./http-api.md) — REST endpoints
4. [Socket.IO contract](./socket-contract.md) — lobby + game + chat events
5. [Game model](./game-model.md) — rules and state machine
6. [Rune system](./rune-system.md) — draw, placement, markers, per-client views
7. [Client integration](./client-integration.md) — what the web client expects (incl. client-only HUD and audio)

## Runtime

| Service | URL (dev) |
|---------|-----------|
| HTTP + Socket.IO | `http://localhost:3000` |
| WebSocket | `ws://localhost:3000` (default namespace) |

- **Package:** `apps/server`
- **Web app:** the server serves `apps/web/dist` (or `WEB_DIST`) from the same origin, so no CORS is needed; `CLIENT_ORIGIN` is only for a web app hosted elsewhere
- **Persistence:** lobby/game/chat state is in-memory; accounts, profiles, coins, and house cosmetics live in one SQLite file (`DATA_DIR/rune-race.db`, via built-in `node:sqlite`, Node >= 22.13). Login tokens are signed with `DATA_DIR/auth-secret` (or `AUTH_SECRET`)
- **Authority:** server owns lobby and game state; clients send intents only

## Monorepo dependencies

| Package | Role |
|---------|------|
| `@rune-race/shared` | Types, Zod command validation, protocol events, `buildClientGameSnapshot` |
| `@rune-race/game-engine` | Authoritative rules (`handleRoll`, rune commands, stepwise movement) |

## Dev commands

```bash
pnpm dev          # web :5173 + server :3000 (from repo root)
pnpm --filter @rune-race/server dev
pnpm --filter @rune-race/game-engine test
```

## LAN / other devices

The server listens on `0.0.0.0:3000` (`HOST` / `PORT` to change) and prints its LAN addresses at startup. Other devices just open `http://<host-ip>:3000`, since the page and the API share one origin.
