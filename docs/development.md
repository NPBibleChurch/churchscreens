# Development

Node 22, pnpm 10, Docker (for MongoDB), Xcode tools (for the Mac player).

```bash
pnpm install
docker run -d --name churchscreens-mongo -p 27117:27017 mongo:7
cat > apps/server/.env.dev <<EOF
MONGO_URL=mongodb://127.0.0.1:27117/churchscreens-dev
STORAGE_PATH=./data/blobs
TMP_PATH=./data/tmp
RUN_WORKER=true
PORT=8080
PUBLIC_URL=http://localhost:8080
SESSION_SECRET=$(openssl rand -hex 32)
EOF
pnpm --filter @churchscreens/server seed        # demo church: 3 users, 8 slides, playlists, 3 screens, schedules
set -a; . apps/server/.env.dev; set +a
pnpm dev:server                                 # :8080
pnpm dev:web                                    # :5173, proxies /api, /device and /blob to :8080
```

Demo sign-in after seeding: `noah@demo.churchscreens.test` / `demo-password-123` (owner).

| Command | What it checks |
|---|---|
| `pnpm test` | Compiler unit tests (`packages/shared`) and the API integration suite (`apps/server/test`, needs MongoDB on :27117 or `TEST_MONGO_URL`; skipped otherwise) |
| `pnpm typecheck` | Strict TypeScript across all packages |
| `pnpm --filter @churchscreens/web build` | Production UI bundle (also type-checks) |
| `node tools/shots.mjs http://localhost:5173 docs/screenshots` | Playwright screenshots of every screen in light, dark and mobile |
| `cd clients/mac && swift test` | Mac player unit tests |

Layout: `packages/shared` (Zod schemas and the schedule compiler used by server and tests), `apps/server`, `apps/web`, `clients/mac`, `design-system/` (source of the tokens and components the UI loads via `apps/web/scripts/sync-ds.mjs`).
