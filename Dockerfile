# syntax=docker/dockerfile:1
#
# Rune Race: one container = API + Socket.IO + the web app, data in the /data volume.
#   docker compose up -d --build
#
# Node >= 22.13 is required (built-in node:sqlite).
ARG NODE_VERSION=24

# ---------- build ----------
FROM node:${NODE_VERSION}-slim AS build
WORKDIR /app
RUN npm install -g pnpm@10.34.5

# Dependency layer: manifests only, so editing source does not reinstall.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
COPY packages/bot-ai/package.json packages/bot-ai/
COPY packages/game-engine/package.json packages/game-engine/
COPY packages/shared/package.json packages/shared/
RUN pnpm install --frozen-lockfile

COPY . .
# VITE_API_URL must stay empty: the browser talks to the same origin that served the page.
RUN pnpm build:app
# Production-only server dependencies, as real folders (no symlinks) so they can be copied between images.
RUN pnpm --filter @rune-race/server deploy --prod --legacy --config.node-linker=hoisted /out

# ---------- runtime ----------
FROM node:${NODE_VERSION}-slim AS runtime
ENV NODE_ENV=production \
    PORT=3000 \
    HOST=0.0.0.0 \
    DATA_DIR=/data \
    WEB_DIST=/app/web \
    RUNE_RACE_CONTAINER=1
WORKDIR /app

COPY --from=build /out/node_modules ./node_modules
COPY --from=build /app/apps/server/dist ./dist
COPY --from=build /app/apps/web/dist ./web

# The database and the token-signing secret live here: mount a volume and back up both files.
RUN mkdir -p /data && chown node:node /data
VOLUME /data
USER node

EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"

CMD ["node", "dist/index.js"]
