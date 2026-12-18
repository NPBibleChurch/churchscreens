---
title: "Development setup"
description: "Run ChurchScreens locally and contribute."
---

# Development setup

ChurchScreens is a TypeScript monorepo (server and web) plus a Swift package (the Mac player). It is MIT-licensed, and contributions are welcome.

## What you need

* **Node 22** and npm 10
* **Docker**, for MongoDB
* **Xcode command-line tools**, only to work on the Mac player

## Repository layout

| Folder | What |
|---|---|
| `packages/shared` | Zod schemas and the **schedule compiler**, used by both server and tests |
| `apps/server` | The Fastify API, background worker and database code |
| `apps/web` | The React and Tailwind admin |
| `clients/mac` | The Swift Mac player |
| `design-system/` | The tokens and components the admin loads |
| `docs-site/` | This documentation |
| `tools/` | Release signing, docs screenshots, and demo and NDI debugging helpers |

## Run it

::: steps
1. **Install dependencies and start MongoDB.**

   ```bash
   npm install
   docker run -d --name churchscreens-mongo -p 27117:27017 mongo:7
   ```

2. **Create the settings file** `apps/server/.env.dev`:

   ```bash
   MONGO_URL=mongodb://127.0.0.1:27117/churchscreens-dev
   STORAGE_PATH=./data/blobs
   TMP_PATH=./data/tmp
   RUN_WORKER=true
   PORT=8080
   PUBLIC_URL=http://localhost:8080
   SESSION_SECRET=<any long random string>
   ```

3. **Start the server and the web app** in two terminals.

   ```bash
   set -a; . apps/server/.env.dev; set +a
   npm run dev:server        # http://localhost:8080
   npm run dev:web           # http://localhost:5173, proxies the API to :8080
   ```

4. **Add demo data** (needs an empty database and a running server):

   ```bash
   npm run seed -w @churchscreens/server
   ```

   It prints a demo sign-in.
:::

## Checks

| Command | What it checks |
|---|---|
| `npm run typecheck` | Strict TypeScript in every package |
| `npm test` | Schedule compiler unit tests and the API integration tests (these need MongoDB on port 27117, or `TEST_MONGO_URL`) |
| `npm run build -w @churchscreens/web` | Production build of the admin |
| `cd clients/mac && swift test` | Mac player tests |

GitHub Actions runs the same checks on every push and pull request.

## Conventions

* **Keep the server the source of truth.** The player makes no scheduling decisions; the shared compiler does.
* **Validate at the edge.** Every request body has a Zod schema in `packages/shared`.
* **Write a test** with a bug fix, especially in the compiler and the API.
* **No secrets in the repo.** Use `.env` files that are not committed.

## Screenshots

`node tools/shots.mjs` captures the admin in light, dark and mobile for review. The pictures in these docs come from `tools/docs-shots.mjs`; see [Writing these docs](/contributing/docs).

## Sending changes

Fork, create a branch, make sure `npm run typecheck` and `npm test` pass, and open a pull request describing what changed and why. For a larger idea, open an issue first.
