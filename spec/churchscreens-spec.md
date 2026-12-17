# ChurchScreens: Spec

An open-source, self-hostable digital signage system for churches and other organizations. It plays scheduled announcement slides on lobby and hallway TVs. It is built around the everyday needs of a church (announcements, schedules and approvals) and leaves out classroom and kids-ministry features.

## 1. Goals and non-goals

**Goals (v1)**

- Schedulable announcement slides. Each slide has its own run window (start/end date, days of week, time of day), so it shows up and drops off without anyone touching it.
- Playlists of slides assigned to screens. Each screen has a weekly schedule plus one-time overrides, and the regular schedule resumes when an override ends.
- Content types: uploaded **images**, uploaded **videos**, **livestreams** (HLS) and **URL embeds**.
- Multi-org from day one. One install can host several orgs, and each org can have several locations/campuses. **Self-hosted mode (`SELF_HOSTED=true`, the default) hides all of that** and behaves as a single-org app (§9.1).
- First client: **Mac player app that publishes a video-only NDI source**. ProPresenter takes it in as live video on the announcements output and keeps handling the Spotify audio as it does today, so the PP → Videohub → lobby path is unchanged (§7.1).
- Uploads are normalized once on the server into a standard playback copy. Clients handle fit/crop themselves and keep playing offline from their cache.
- Client protocol is the same on every device, so Android TV and Apple TV clients can be added later without server changes.

**Non-goals (v1)**

- Kids ministry: classroom lesson videos, check-in name lists, countdown overlays
- Worship/service presentation (ProPresenter's job)
- Built-in slide designer. Graphics come from Canva, Photoshop, ProPresenter exports and similar tools.
- Multi-zone layouts (sidebar, ticker). The data model leaves room for them; see §11.
- Portrait screens. Landscape only for now.
- Church-management and calendar integrations (listed as future work)

## 2. Architecture

```
┌──────────────────────── Server (Docker Compose, one image) ─────────────────────┐
│                                                                                  │
│  web container: Fastify API + serves React SPA  ◄──────►  mongo container        │
│        │  (RUN_WORKER=true also runs the worker in-process)    ▲                 │
│        │ enqueue jobs (Agenda, Mongo-backed)                   │                 │
│        ▼                                                       │                 │
│  worker container: ffmpeg · sharp · Playwright  ───────────────┘                 │
│        │                                                                         │
│        ▼                                                                         │
│  blob storage: shared volume (default) or S3 (MinIO/R2/AWS)                      │
└──────────────────────────────────────────────────────────────────────────────────┘
                     ▲  HTTPS: manifest + content-addressed assets
                     │  WebSocket: push "manifest changed", commands, heartbeats
      ┌──────────────┼───────────────────┬──────────────────┐
   Mac player      Android TV (later)    Apple TV (later)
   Swift, NDI out  Kotlin/ExoPlayer      Swift/AVPlayer
      │
      ▼  NDI (video only)
   ProPresenter (announcements output, live video + its own Spotify audio) → Videohub → lobby TVs
```

**Key decisions**

| Decision | Choice | Why |
|---|---|---|
| Who decides what plays when | **Server compiles a timeline.** Clients just look up the current entry in a flat list of timestamps. | The schedule logic lives in one place (TypeScript). Every client stays simple, and offline playback is trivial. |
| Media processing | **Normalize once per asset**, not per screen: keep the original plus one standard playback copy (§5). Clients scale and fit locally. | Every client (Mac, Apple TV, Android TV) can scale and decode 1080p/4K itself. Normalizing still guards against codec gaps on cheap Android boxes, oversized phone uploads and broken files, and catches problems at upload time instead of on a Sunday. |
| Asset delivery | **Content-addressed** (`sha256` filenames), immutable, cacheable | Clients only download what changed, can verify every file, and can safely clear out old ones. |
| Job queue | Agenda (MongoDB) | Self-hosters don't have to run Redis |
| Processes | **One Docker image, two roles.** `ROLE=web` runs Fastify (API, WebSocket, and the built React SPA via `@fastify/static`). `ROLE=worker` runs the job processor. `RUN_WORKER=true` on the web role also starts the worker in the same process. | Default deployment is just `web`, `worker` and `mongo`. Small installs can run a single app container plus Mongo. |
| Monorepo | npm workspaces | `apps/server` (Fastify + worker entry points), `apps/web` (React, built into the server image), `packages/shared` (types, Zod schemas, schedule compiler), `clients/mac` (Swift) |

## 3. Domain model (MongoDB collections)

All org-scoped documents have `orgId`, and every query is filtered by it.

| Collection | Key fields |
|---|---|
| `orgs` | `name`, `slug`, `timezone`, `settings` (default slide duration, branding) |
| `locations` | `orgId`, `name`, `timezone` (overrides the org's) |
| `users` | `email`, `name`, `passwordHash`, `mfa`, `preferences.theme` (`system` · `light` · `dark`) |
| `memberships` | `userId`, `orgId`, `role` (`owner` · `admin` · `editor` · `viewer`), optional `locationIds` limit |
| `assets` | `type` (`image` · `video` · `stream` · `url`), `name`, `source` (original blob key or URL), `meta` (dimensions, duration, codec), `status` (`processing` · `ready` · `failed`), `tags` |
| `renditions` | `assetId`, `kind` (`original` · `playback` · `poster` · `snapshot`), `blobKey`, `sha256`, `bytes`, `mime`, `width`, `height`, `status`. For URL snapshots: `capturedAt`, `refreshEverySec` |
| `slides` | `assetId`, `title`, `durationSec` (images/URLs; video defaults to its length), `fit` (`cover` · `contain`), **`window`** (see §4.1), `tags`, `status` (`draft` · `pending` · `published` · `archived`), `pendingRevision` (an editor's unapproved change to a published slide), `submittedBy`, `reviewedBy`, `reviewNote` |
| `playlists` | `name`, `items[]`. Each item is a `slideId` or a **tag rule** (e.g. "all published slides tagged `lobby`"), plus `order` (`manual` · `shuffle`) |
| `screenGroups` | `name`, `locationId`. A schedule can target a group, and each screen inherits from its group. |
| `screens` | `name`, `locationId`, `groupIds[]`, `resolution` (output size, e.g. 1920×1080), `frameRate`, `audioEnabled` (default off), `deviceId`, `lastSeen`, `status` |
| `schedules` | `targetType` (`screen` · `group`), `targetId`, `kind` (`weekly` · `oneTime`), `blocks[]` (see §4.2), `priority` |
| `devices` | `platform`, `model`, `agentVersion`, `tokenHash`, `pairedAt`, `lastHeartbeat` (snapshot), `cache` (bytes used/free) |
| `pairingCodes` | `code`, `deviceNonce`, `expiresAt` (TTL index) |
| `auditLog` | `actor`, `action`, `entity`, `diff`, `at` (TTL optional) |

### 3.1 Approval workflow

Editors can't publish on their own. Owners and admins can.

```
draft ──(editor submits)──► pending ──(admin approves)──► published
                              │
                              └──(admin rejects with a note)──► draft
```

- An editor creates or changes a slide (asset, title, window, tags), then submits it. Admins get an email and see a "Pending approval" count on the dashboard.
- **Changes to a live slide don't go live until approved.** The edit is saved as a pending revision (`slides.pendingRevision`), and the published version keeps playing. Approving swaps it in; rejecting discards it and notifies the editor with the admin's note.
- Admins' own edits publish immediately. Editors may archive their own slides without approval, since taking something down is always safe.
- Every submit, approve and reject goes in the audit log.

## 4. Scheduling

There are three layers. Each one narrows what the one above allows.

### 4.1 Slide window (the "announcement" layer)

```ts
window: {
  startsAt?: Date;        // first moment it may play
  endsAt?: Date;          // auto-expire (e.g. the night of the event)
  daysOfWeek?: number[];  // 0–6; omit = every day
  timeOfDay?: { start: "HH:mm"; end: "HH:mm" }[]; // e.g. only before/after services
}
```

A playlist plays only the slides that are both **published** and **inside their window** at that moment. Expired slides are archived automatically after `endsAt + N days` (an org setting) so libraries stay tidy.

### 4.2 Screen schedule (the "which playlist" layer)

- **Weekly schedule.** Blocks of `{ daysOfWeek, start, end, playlistId }`. Gaps fall back to the screen's **default playlist**, or to black if there's none.
- **One-time schedule.** Blocks of `{ startsAt, endsAt, playlistId }` for a VBS week, a conference or a special service. While a one-time block is active it beats every weekly block, and the weekly schedule resumes when it ends.
- **Precedence, highest first:** screen one-time → group one-time → screen weekly → group weekly → screen default playlist → org default playlist.
- **Livestream takeover (optional per block):** "Play stream X if it's live, otherwise the playlist." The client probes the HLS URL and falls back silently.

### 4.3 Compiled timeline

The schedule compiler in `packages/shared` turns all of the above into a list per screen:

```json
{ "from": "2026-12-20T13:00:00Z", "to": "2026-12-20T15:30:00Z",
  "sequence": [ { "slideId": "…", "rendition": "sha256:…", "durationSec": 10 }, … ] }
```

- **Horizon:** 14 days. The server recompiles when any input changes, and also nightly to roll the horizon forward.
- Time zones are resolved on the server (screen's location → org). Daylight-saving transitions are handled there, so clients only ever see UTC.
- Slide windows that open or close partway through a block split it into several entries.
- Unit tests for the compiler are the most important tests in the project: DST weekends, overlapping overrides, empty windows, back-to-back one-timers.

## 5. Media pipeline (worker)

Each asset is processed **once**: the original is kept, and one standard **playback** copy is made for clients to download. Clients do fit/crop (`cover`/`contain`) at their own output size.

| Asset type | Playback copy |
|---|---|
| Image | `sharp` → apply the EXIF rotation, convert to sRGB, strip metadata, cap the long edge at `IMAGE_MAX_EDGE` (default 3840 px, never upscale) → JPEG (default q82, mozjpeg), or palettised PNG only if the image has real transparency (an all-opaque alpha channel is treated as opaque). Images larger than 1920×1080 also get a 1920×1080 `hd` variant for screens that can't use the larger one. |
| Video | `ffmpeg` → H.264 High, SDR (HDR tone-mapped), same resolution as the source up to 1080p (or 2160p for 4K sources), fps normalized to 30 or 60, CRF ~21 with a bitrate cap, `+faststart`, AAC stereo kept, so screens with audio turned on can play it. Also extracts a poster frame. If the upload is already a compliant H.264 MP4 under the caps, it's used as-is (remux only). |
| URL embed | Playwright (Chromium) captures a 1920×1080 (or 3840×2160) screenshot every `refreshEverySec` (default 300 s). Each capture is a new `snapshot` rendition with a new hash, and the manifest change gets pushed. TV clients may render the URL live instead (§7.2). |
| Livestream | No transcoding. Stores the HLS URL plus the client's fallback. A worker health-checks it to show "live / offline" in the UI. |

Uploads go straight to the server, or to S3 via presigned PUT, with tus/resumable upload for large videos. Size limits, allowed types and per-org storage quotas are settings. Files that can't be decoded fail at upload with a clear error in the UI, and never reach a screen. The UI shows a preview frame for every asset.

## 6. Server API (Fastify)

- **Plugins:** `@fastify/jwt` (sessions as an httpOnly cookie), `@fastify/multipart`, `@fastify/websocket`, `@fastify/rate-limit`, `@fastify/swagger`. Schemas use Zod via `fastify-type-provider-zod` and are shared with the web app.
- **Auth:** email + password (argon2id), magic link, optional TOTP. OIDC is planned for later.

**Admin API (`/api/v1`, cookie auth, org from path)**

In self-hosted mode, the `/orgs/:org` prefix is optional: `/api/v1/slides` resolves to the single org. The prefixed routes still work, so clients don't care which mode the server is in.

| Area | Endpoints |
|---|---|
| Orgs & users | `GET/POST /orgs` (multi-tenant mode only; 404 when self-hosted), `/orgs/:org/members`, invitations |
| Assets | `POST /orgs/:org/assets` (upload / register URL or stream), `GET /assets?type&tag&q`, `GET /assets/:id/renditions` |
| Slides | CRUD, `POST /slides/:id/submit` (editor), `POST /slides/:id/approve` and `/reject` `{note}` (admin), `POST /slides/:id/publish` (admin), `GET /slides?status=pending`, `POST /slides/bulk` (tag, archive, extend window; admin only for anything that publishes) |
| Playlists | CRUD, `GET /playlists/:id/preview?at=<iso>` (what would play at time X) |
| Screens & groups | CRUD, `POST /screens/pair` `{code}`, `POST /screens/:id/commands` (`reload` · `reboot` · `identify`) |
| Schedules | CRUD, `GET /screens/:id/timeline?from&to` (renders the compiled timeline as a calendar) |

**Device API (`/device/v1`, bearer device token)**

| Endpoint | Purpose |
|---|---|
| `POST /pair/start` | Device sends `{platform, model, nonce}` and gets back a 6-character code (shown on the TV, 15-minute TTL) |
| `GET /pair/poll?nonce=` | Returns the device token once an admin has claimed the code |
| `GET /manifest` | Compiled timeline + asset list `{sha256, url, bytes}` + `etag`. Supports `If-None-Match`. |
| `GET /assets/:sha256` | Immutable blob, `Range` support, signed short-lived URL if served from S3 |
| `WS /socket` | Server → device: `manifest.changed`, `command`. Device → server: `heartbeat`, `ack` |
| `POST /logs` | Batched client logs (ring buffer) |
| `GET /agent/latest?platform=` | Self-update metadata (version, sha256, ed25519 signature) |

## 7. Clients

### 7.1 Mac player with NDI output (v1, first client)

**Why it exists.** The lobby is fed by ProPresenter through the Videohub, and ProPresenter already handles the pre-service Spotify audio. The Mac player only replaces PP's announcement loop with scheduled slides, delivered as an NDI video source. **Audio is off by default**, which is what the lobby needs: ProPresenter handles the music.

**Signal flow**

```
ChurchScreens server ──manifest/assets──► ChurchScreens Player (Mac) ──► NDI source "CHURCHSCREENS (Lobby)"  (video; audio only if enabled)
                                                                 ▼
          ProPresenter announcements output: NDI live video + PP's existing Spotify audio
                                                                 ▼
                                          Videohub → lobby TVs
```

During service nothing changes: the Videohub routes the ATEM to the lobby, as it does today.

**Stack**

- Swift / SwiftUI menu-bar app (macOS 13+, Apple silicon and Intel), launches at login, no Dock icon.
- **Playback/compositing:** AVFoundation for video (`AVPlayerItemVideoOutput`), Core Image/Metal to composite stills, fit modes and crossfades into `CVPixelBuffer`s at a fixed output rate. It renders off-screen, with no window needed. An optional preview window is there for troubleshooting.
- **NDI:** NDI SDK for Apple (free, linked dynamically). One sender, with the name set per screen, at the screen's configured resolution and frame rate (UYVY/BGRA), with clock-locked timing. Audio follows the screen's **audio on/off** setting: when it's on, the player sends slide-video audio as 48 kHz stereo on the NDI stream; when it's off (the default), it sends video only.
- **Sync, cache, pairing, heartbeats, commands:** the same device protocol as every other client (§6). The pairing code shows in the menu-bar popover and on the NDI output. The cache lives in `~/Library/Application Support/ChurchScreens`.
- **Output format:** set per screen in the admin UI (default 1920×1080 @ 30 fps; 60 fps optional). The player scales the standard playback copies to that size.
- **Distribution:** signed and notarized DMG, with Sparkle for automatic updates.

**ProPresenter setup (documented, not automated)**

1. Add the NDI source as a live video input in ProPresenter.
2. On the announcements output, show that live video full-screen (a single "ChurchScreens" announcement slide or a look/layer that's always on), in place of the current announcement loop.
3. Leave the Spotify audio routing as it is today, and keep the screen's audio turned off in ChurchScreens.

The player can run on the ProPresenter Mac or on any other Mac on the same network. It doesn't depend on PP, and PP only needs to see the NDI source.

**Notes**

- NDI latency (~1–3 frames) doesn't matter for signage.
- If the player stops sending, PP shows whatever it shows for a missing live input. Consider a fallback announcement slide in PP, and have the server alert when the player's heartbeat drops during a scheduled block.

**Zero-code prototype (do this first):** OBS on a Mac with a browser source pointed at a looping web page and the DistroAV plugin for NDI output, sent into PP's announcements output. It proves the PP path before any Swift gets written.

### 7.2 Future clients

| Platform | Stack | Differences |
|---|---|---|
| Android TV / Google TV | Kotlin, ExoPlayer (Media3), WorkManager for sync | Can render URL slides live in a WebView. Launch-on-boot + kiosk via device-owner mode. |
| Apple TV | Swift, AVPlayer | No WebView on tvOS, so URL slides stay as screenshots. Distribute via TestFlight / App Store. |
| Web player | React page at `/play` | For smart-TV browsers and testing. Also handy as a live preview in the admin UI. |

All clients use the same device API, pairing flow and manifest format. A client advertises its `capabilities` (e.g. `liveUrl`, `hls`, `max4k`). The server uses them only to pick between a URL's live page and its snapshot, and to skip 4K copies on clients that can't play them.

## 8. Admin UI (React + Tailwind)

**Light and dark mode**

- Every screen of the admin UI ships in both themes. A **Theme** control (System · Light · Dark) sits at the bottom of the sidebar. The default is **System** (`prefers-color-scheme`, updating live when the OS switches).
- The choice is saved per user (`users.preferences.theme`) so it follows them across browsers, and cached in `localStorage` so the right theme applies before the first paint.
- A `data-theme` attribute on `<html>` (Tailwind's `dark:` variant keyed to `[data-theme="dark"]`), set by an inline script in `index.html` before React loads (no flash of the wrong theme). Components use `dark:` variants on top of a small set of semantic colors (background, surface, border, text, muted, accent, plus status colors for live/pending/draft/offline), defined once as CSS variables in the Tailwind theme so both modes stay in sync.
- Both themes meet WCAG AA contrast (4.5:1 for body text, including badges and muted labels). Slide thumbnails and previews are never re-tinted: they show the artwork exactly as screens will.
- Look and components come from the **ChurchScreens design system**: pine (brand), candle (accent), plum and sage neutrals; Bricolage Grotesque headings, Figtree text, JetBrains Mono for times and codes. Tailwind's theme maps to the system's CSS variables (`colors.pine = 'var(--pine)'` …) instead of Tailwind's default palette, and `data-theme` on `<html>` switches light and dark. Mockups: the ChurchScreens admin UI design (Dashboard, Slides, Review, Schedule in light and dark).


- **Dashboard:** a pending-approval queue for admins, plus screens grouped by location, with online/offline status, what's playing now, last-seen time, temperature/throttle warnings, and slides expiring this week.
- **Library:** drag-and-drop upload, a grid of assets, filters by tag and type, processing status.
- **Slides:** set the window with presets ("until event date", "Sundays only", "before and after services"), bulk extend/expire, a calendar view of which announcements run when. Editors see a "Submit for approval" button in place of "Publish"; admins get a review screen showing the slide, its window and, for edits, what changed.
- **Playlists:** drag to reorder, add slides by tag rule, a preview player with a time-travel scrubber ("show me Sunday 9:45 AM").
- **Screens:** pairing (enter code), group assignment, output resolution/frame rate, audio on/off, remote commands.
- **Schedule:** a week grid per screen/group for blocks, a list of one-time overrides, and a timeline view of the compiled result.
- **Settings:** org (or just "Settings" in self-hosted mode), locations, members/roles, storage usage, API tokens.

Live updates over WebSocket (screen status, processing progress). Mobile-friendly layout so staff can pull an announcement from their phone.


## 9. Security and multi-tenancy

### 9.1 Self-hosted mode vs. multi-tenant mode

`SELF_HOSTED` (default `true`) controls whether multi-tenancy shows up anywhere. The data model is identical in both modes, so every document keeps its `orgId` and an install can switch to multi-tenant mode later without a migration.

| | `SELF_HOSTED=true` (default) | `SELF_HOSTED=false` |
|---|---|---|
| Orgs | Exactly one. A first-run setup wizard creates it along with the owner account. | Any number. Users can belong to several. |
| Sign-up | Closed after setup. New users join by invitation only. | Open sign-up creates a new org (can be disabled with `ALLOW_SIGNUP=false`). |
| UI | No org switcher, no "create org", no org slug in URLs. "Org settings" is just "Settings." | Org switcher in the header, org slug in URLs (`/o/:org/...`), create/leave org. |
| API | `/orgs/:org` prefix optional; `/orgs` list/create returns 404. | Prefix required. |
| Instance admin | Not shown. The owner manages everything. | `INSTANCE_ADMIN_EMAILS` lists users who can see all orgs, set storage quotas and suspend orgs. |
| Quotas | Not shown (no limits by default). | Per-org storage and screen limits. |

**Safety check:** if `SELF_HOSTED=true` and the database already holds more than one org, the server refuses to start and logs a clear error. Org data is never silently hidden.

### 9.2 Access control

- Every admin route checks org membership and role. Location-limited members only see their locations' screens.
- Device tokens are random 256-bit values, stored as hashes, scoped to one screen, and can be revoked from the UI.
- Asset URLs are content-hashed and **also** signed (time-limited), so one org can't guess another org's media.
- Pairing codes are short-lived and rate-limited per IP. Claiming a code requires an admin session.
- URL-embed capture runs Playwright in a sandboxed container with no access to internal networks (egress allowlist), so it can't be used to reach internal services.
- Audit log of content and schedule changes.

## 10. Deployment (self-host)

**One image, `churchscreens/server`** (multi-arch amd64/arm64). It contains the Fastify server, the built React app, the worker code, ffmpeg, and Playwright's Chromium. The role is picked by environment variables:

| Env var | Values | Effect |
|---|---|---|
| `ROLE` | `web` (default) · `worker` | `web` serves the API, WebSocket, device endpoints and the React app (`@fastify/static`, SPA fallback to `index.html`). `worker` runs only the Agenda job processor; no HTTP except `/healthz`. |
| `RUN_WORKER` | `false` (default) · `true` | With `ROLE=web`, also starts the job processor in the same process. Good for small installs; a separate worker keeps heavy ffmpeg jobs from slowing the API. |
| `WORKER_CONCURRENCY` | number (default 1) | Parallel media jobs per worker process. |
| `SELF_HOSTED` | `true` (default) · `false` | Hides multi-tenancy: single org, first-run setup wizard, invite-only users, no org switcher (§9.1). Set to `false` to host several orgs. |
| `ALLOW_SIGNUP`, `INSTANCE_ADMIN_EMAILS` | | Multi-tenant mode only. |
| `MONGO_URL`, `STORAGE_DRIVER` (`local` · `s3`), `STORAGE_PATH`, `S3_*`, `PUBLIC_URL`, `SESSION_SECRET`, `SMTP_*` | | Shared by both roles. |

Jobs are claimed through Agenda's Mongo locks, so any number of worker processes (or web processes with `RUN_WORKER=true`) can run safely side by side.

**Default `docker-compose.yml`: three containers**

```yaml
services:
  web:
    image: churchscreens/server
    environment: { ROLE: web, MONGO_URL: mongodb://mongo/churchscreens, STORAGE_DRIVER: local, STORAGE_PATH: /data/blobs }
    ports: ["8080:8080"]
    volumes: [blobs:/data/blobs]
    depends_on: [mongo]
  worker:
    image: churchscreens/server
    environment: { ROLE: worker, MONGO_URL: mongodb://mongo/churchscreens, STORAGE_DRIVER: local, STORAGE_PATH: /data/blobs }
    volumes: [blobs:/data/blobs]
    depends_on: [mongo]
  mongo:
    image: mongo:8
    volumes: [mongo:/data/db]
volumes: { blobs: {}, mongo: {} }
```

- **Minimal variant:** drop the `worker` service and set `RUN_WORKER=true` on `web`.
- **Storage:** with `local`, the blob volume is shared by `web` and `worker`. With `s3`, no shared volume is needed (MinIO, Cloudflare R2, AWS).
- **TLS:** put any reverse proxy (Caddy, Traefik, Cloudflare Tunnel) in front. None is bundled.
- **Backups:** `mongodump` plus a snapshot of the blob volume or bucket, documented.
- **License:** MIT (matches your other open-source projects). Not finalized.

## 11. Roadmap

| Phase | Scope |
|---|---|
| **M-1: Prototype** | OBS + browser source + DistroAV → ProPresenter announcements output. Confirms the PP NDI path. |
| **M0: Foundations** | Monorepo, auth, orgs/members, assets + image/video normalization, Docker Compose |
| **M1: Mac player MVP** | Pairing, manifest, Swift player, NDI video out, image + video slides, playlists, slide windows, weekly schedule, offline cache |
| **M2: Scheduling & ops** | One-time overrides, groups, timeline preview, heartbeats/dashboard, remote commands |
| **M3: Streams, URLs, release** | HLS livestream slides, URL screenshot slides, Sparkle updates, docs, v1.0 |
| **Later** | Web player, Android TV, Apple TV, scheduled Videohub routing (TCP 9990 protocol), zones/layouts (sidebar of upcoming events, ticker, clock), church calendar import, room-booking door signs, content approval workflow, OIDC |

## 12. Decisions log

| Topic | Decision |
|---|---|
| Audio | On/off per screen (default off). The Mac player sends slide-video audio over NDI only when it's on. |
| Which Mac | It doesn't matter: the ProPresenter Mac or any Mac on the network. |
| Approval | Editors' slides, and their edits to live slides, need admin approval (§3.1). |
| Orientation | Landscape only for now. |
| Livestream | Generic HLS URL source. No platform-specific integrations. |
| Name | ChurchScreens (for now). |
