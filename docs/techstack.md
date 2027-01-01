# Techstack — Rune Race

- Monorepo: `pnpm` workspaces
- Client: `Vite`, `TypeScript`, `React`
- UI: `Tailwind CSS`, `shadcn/ui`
- 3D: `React Three Fiber` + `drei`
- Realtime: `Socket.IO`
- Server: `Node.js` (>= 22.13) + `TypeScript` + `Fastify`; serves the built web app from the same origin
- Client state: `Zustand`
- Schema/validation: `Zod`
- Persistence: `SQLite` through Node's built-in `node:sqlite` — accounts, profiles, coins, house cosmetics (one file, no external database)
- Auth: local accounts (guest or username + password, `scrypt`), HMAC-signed tokens
- Packaging: Docker (`Dockerfile`, `docker-compose.yml`) and a portable Windows zip (`pnpm package:portable`)
- Shared game data: `@rune-race/shared` (protocol, coins, `HOUSE_CATALOG`, profile emojis)

See [self-hosting](./self-hosting.md) to run it.
