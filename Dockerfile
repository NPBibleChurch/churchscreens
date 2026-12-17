# syntax=docker/dockerfile:1
# One image, two roles: ROLE=web (API + admin UI + device endpoints) or ROLE=worker (media processing, snapshots, schedulers).

FROM node:22-bookworm-slim AS build
RUN corepack enable
WORKDIR /repo
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile
COPY packages packages
COPY apps apps
COPY design-system design-system
RUN pnpm --filter @churchscreens/web build && pnpm --filter @churchscreens/server build

FROM node:22-bookworm-slim AS runtime
ARG INSTALL_BROWSER=true
ENV NODE_ENV=production
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg ca-certificates tini curl \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build /repo/apps/server/dist/ ./
RUN npm install --omit=dev --no-audit --no-fund \
    && if [ "$INSTALL_BROWSER" = "true" ]; then npx --yes playwright@1 install --with-deps chromium && rm -rf /var/lib/apt/lists/*; fi
COPY --from=build /repo/apps/web/dist ./web
ENV WEB_DIST=/app/web STORAGE_PATH=/data/blobs TMP_PATH=/data/tmp PORT=8080 ROLE=web
RUN mkdir -p /data && chown -R node:node /data /app
USER node
VOLUME /data
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD curl -fs http://127.0.0.1:${PORT}/healthz || exit 1
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "index.mjs"]
