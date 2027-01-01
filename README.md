# Rune Race

![Banner](docs/media/banner.jpg)

**The classic horse race — with secret Runes, bluffs, and 3D chaos.**

Race your horses home in a modern take on Ludo / Parcheesi. Draw powerful Rune cards, plant invisible traps on the track, and spoof who placed them so nobody knows who to trust.

> **The online version has been shut down.** The only hosted version left is **[rune-race-solo.onrender.com](https://rune-race-solo.onrender.com)**, where you play against the computer in your browser: no account, no online rooms.

**Want to play with friends?** Run your own server: one command, no cloud account, no database to install — see [Self-hosting](#self-hosting).

---

## Screenshots

![Gameplay](docs/media/gameplay.png)
![Lobby](docs/media/lobby.png)
![Runes](docs/media/runes.png)

## Why play

- **Familiar race, sharper tactics** — roll, leave the stable, kick rivals home… then layer Runes on top.
- **Secret markers** — place support boosts or nasty traps without revealing the card type.
- **Spoofed identity** — pin someone else’s face on your marker and watch the table spiral.
- **Live multiplayer** (self-hosted server) — create a room, invite friends, or jump in with bots.
- **Play vs computer** — a whole game against 1–3 bots runs inside your browser tab: [on the web](https://rune-race-solo.onrender.com), or "Chơi với máy" on the Play page of your own server.
- **3D board** — watch every hop and Rune trigger unfold on a living board.

## How a match feels

1. Join a lobby and pick your seat, or choose how many bots to face.
2. On your turn, draw Runes into your hand.
3. Everyone who still holds placeable cards can drop markers at once.
4. Roll the dice, move step by step, and pray you didn’t just walk into a Freeze.
5. First to bring both horses home wins.

Full design rules: [`docs/rune-specs.md`](./docs/rune-specs.md) · early concept notes: [`docs/proposal.md`](./docs/proposal.md)

## Self-hosting

Rune Race runs as **one Node process**: it serves the web app, the API and Socket.IO, and keeps accounts, coins and items in a single SQLite file. Friends on the same network (LAN, Tailscale, ZeroTier…) just open the address it prints.

**From source** — requires Node.js ≥ 22.13 and [pnpm](https://pnpm.io):

```bash
git clone https://github.com/<your-org>/rune-race.git
cd rune-race
pnpm install
pnpm start
```

```
Rune Race is running.
  This computer:  http://localhost:3000
  Other devices:  http://192.168.1.20:3000
  Data folder:    ./data
```

**Docker:** `docker compose up -d --build`

**No install (Windows):** `pnpm package:portable` makes a zip with Node included; unzip and run `start.bat`.

Back up the whole data folder (`rune-race.db` **and** `auth-secret`). There is no email, so forgotten passwords are reset by the host: `pnpm reset-password <username>`. Full guide, all settings, backups and Docker details: [`docs/self-hosting.md`](./docs/self-hosting.md).

**Play vs computer only, as a static site:** `pnpm build:solo` writes a site with no server, accounts or online rooms to `apps/web/dist-solo`. [`render.yaml`](./render.yaml) deploys it as a Render static site; that is what runs at [rune-race-solo.onrender.com](https://rune-race-solo.onrender.com).

Development: `pnpm dev` (web on :5173 with hot reload, server on :3000).

## Monorepo layout

```
apps/web          # React + Vite + React Three Fiber client
apps/server       # Fastify + Socket.IO API, SQLite storage, serves the web build
packages/shared   # Shared types & protocol
packages/game-engine
packages/bot-ai
```

Tech overview: [`docs/techstack.md`](./docs/techstack.md)

## Team

Rune Race is built by **JJ & Co.** for FPTU's Experiential Entrepreneurship (EXE201) program.

| Name | Role |
|------|------|
| Lê Phương Linh Nga | Leader |
| Bùi Việt Dũng | Developer |
| Nguyễn Thành Vinh | Resource Manager |
| Trần Thủy Bình | Tester |
| Doãn Thị Hà Trang | Marketing |
| Trần Thị Việt Hà | Marketing |

**Supporters:** Đặng Phúc Khanh · Khánh Phạm · Bùi Minh Đăng (AKA) · Dương Trọng Khánh · Bùi Thị Bắp (a cute cat)

Contact: [runerace.team@gmail.com](mailto:runerace.team@gmail.com)

## Disclaimer

The original online instance (`rune-race.onrender.com`) has been shut down. Apart from the play-vs-computer site above, this project is now meant to be run by whoever wants to play it.

This repository is provided **as-is**, without warranty of any kind. JJ & Co. is not responsible for availability, security, data handling, or behavior of any deployment built from this code. Whoever runs a server is responsible for the accounts and data stored on it.

## License

[GNU GPL v3](./LICENSE)
