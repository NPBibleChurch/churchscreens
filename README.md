<p align="center">
  <img src="docs/assets/img/readme-banner.png" alt="ChurchScreens: announcements that run themselves" width="100%">
</p>

<p align="center">
  <a href="https://github.com/NPBibleChurch/churchscreens/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/NPBibleChurch/churchscreens/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://npbiblechurch.github.io/churchscreens/"><img alt="Docs" src="https://img.shields.io/badge/docs-read-1D5C4D"></a>
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-E9A23B"></a>
  <img alt="Self-hosted or multi-tenant" src="https://img.shields.io/badge/deploy-Docker%20%C2%B7%20Heroku%20%C2%B7%20anywhere-12382F">
</p>

<p align="center">
  <a href="https://npbiblechurch.github.io/churchscreens/"><b>Documentation</b></a> &nbsp;·&nbsp;
  <a href="#quick-start">Quick start</a> &nbsp;·&nbsp;
  <a href="#what-it-does">What it does</a> &nbsp;·&nbsp;
  <a href="#players">Players</a> &nbsp;·&nbsp;
  <a href="https://npbiblechurch.github.io/churchscreens/self-hosting/docker/">Self-hosting</a>
</p>

---

## Your lobby screens, on autopilot

Most church screens show whatever someone last remembered to copy onto a USB stick. **ChurchScreens** puts them under one calm, simple system:

- A volunteer **uploads a slide** (or designs one in the browser) and says when it should run.
- A leader **approves it**, so nothing goes on the big screen unreviewed.
- Every screen in the building **plays the right thing at the right time**, and stops when the event is over.

**Simple on purpose.** There is one job to do (get the right announcement on the right screen) and the app does it with a handful of screens a volunteer can learn in an afternoon. Free and open source, with no per-screen fee and no vendor lock-in.

<p align="center">
  <img src="docs/assets/img/dashboard.png" alt="The ChurchScreens dashboard showing screens online, slides waiting for approval and what is expiring" width="88%">
</p>

## What it does

### Slides with a start, an end and a reviewer

Upload JPG, PNG, WebP, GIF, **Photoshop (PSD)** files or video, or use the built-in **slide designer** for a quick text slide. Give each slide a run window (*Dec 1 to Dec 24, Sundays only*) and it plays only inside it. Editors submit, admins approve, and a full audit log records who did what.

<p align="center">
  <img src="docs/assets/img/slides.png" alt="The slide library as a grid of cards with status badges" width="88%">
</p>

### A schedule that thinks in church weeks

Build **playlists** by hand or by tag rules ("everything tagged *youth*"), then drop them onto a weekly grid: a welcome loop on weekdays, a pre-service loop before Sunday, a special loop for Christmas Eve. Gaps fall back to a default playlist, and each screen gets its own compiled timeline.

<p align="center">
  <img src="docs/assets/img/schedule.png" alt="The weekly schedule grid with playlist blocks" width="88%">
</p>

### Screens you can see and control from anywhere

Pair a screen with a six-character code. See which screens are online, what each one is playing right now, and **preview exactly what a screen will show** at any time. Flash a screen's name to find it in the hallway, reload it, or restart it. If a screen goes quiet during a scheduled block, admins get an email.

<p align="center">
  <img src="docs/assets/img/screen-detail.png" alt="A screen's detail panel with health, remote controls and a preview button" width="88%">
</p>

### And the details that make it dependable

| | |
|---|---|
| **Keeps playing offline** | Screens cache the schedule and every file, verified by checksum, so a network or server outage never blanks the lobby. |
| **Big files, sensibly** | Images and videos are converted for playback (up to 4K, plus an HD copy), and your originals are always kept and downloadable. |
| **Live streams** | Point a slide at an HLS stream and it takes over the screen while you are live, then falls back to the playlist. |
| **Web pages as slides** | Snapshot any public page (a calendar, a verse of the day) on a refresh schedule. |
| **Multi-campus ready** | Locations, screen groups, roles (viewer, editor, admin, owner), API tokens, and two-factor sign-in. |
| **Yours to run** | Docker image, MongoDB, and local disk or any S3-compatible storage such as Cloudflare R2. Or run it multi-tenant for several churches. |

## Players

A *player* is whatever puts pixels on a screen. Pick what you already own.

| Player | Best for | How it works |
|---|---|---|
| **[Mac player](https://npbiblechurch.github.io/churchscreens/mac-player/install/)** | Churches with a Mac and ProPresenter or a video switcher | A menu-bar app that outputs a full-screen display **or an NDI source** your production software can pick up. |
| **[Android TV player](https://npbiblechurch.github.io/churchscreens/android-tv/install/)** | A dedicated lobby TV | A Kotlin app for Android TV and Google TV boxes and sticks. Plays straight to the TV over HDMI. |
| **[Browser player](https://npbiblechurch.github.io/churchscreens/browser-player/setup/)** | Raspberry Pi, a mini PC, a Chromebox, a smart TV | Open `/player` on your server, enter a code, done. Nothing to install. |

All three pair the same way, cache everything for offline play, and report their health back to the dashboard.

## Quick start

You need Docker. Five minutes, one server.

```bash
git clone https://github.com/NPBibleChurch/churchscreens.git
cd churchscreens
cp .env.example .env          # set PUBLIC_URL and SESSION_SECRET (openssl rand -hex 32)
docker compose up -d --build
```

1. Open your `PUBLIC_URL`. The first visit creates the **owner account** and your church.
2. Go to **Media** and upload a slide, or choose **Slides → Design a slide**.
3. On a screen, open `https://your-server/player` (or install a [player app](#players)). It shows a pairing code.
4. In **Screens → Pair a screen**, enter the code and pick a default playlist. The screen starts playing.

That is a working signage system. Add a schedule when you want announcements to come and go on their own.

> **Putting it on the internet?** Read [TLS and reverse proxies](https://npbiblechurch.github.io/churchscreens/self-hosting/tls/) first. For a hosted setup (Heroku, a VPS, object storage), see the [self-hosting guide](https://npbiblechurch.github.io/churchscreens/self-hosting/docker/).

## How it fits together

```mermaid
flowchart LR
  A["Admin web app<br/>slides · playlists · schedule · approvals"] --> S["ChurchScreens server<br/>Fastify · MongoDB · ffmpeg"]
  S -->|"signed schedule + files"| P1["Mac player<br/>NDI or full screen"]
  S -->|"signed schedule + files"| P2["Android TV player"]
  S -->|"signed schedule + files"| P3["Browser player"]
  P1 & P2 & P3 -->|"heartbeats, now playing"| S
```

One Docker image runs both roles: **web** (API, admin app, device endpoints) and **worker** (video and image processing, page snapshots, schedulers). Players only ever talk to a small, versioned device API, so they keep playing even when the server is unreachable.

## Documentation

Everything is in the **[user docs](https://npbiblechurch.github.io/churchscreens/)**, with screenshots of every screen:

- **Using it:** [slides](https://npbiblechurch.github.io/churchscreens/using/slides/), [playlists](https://npbiblechurch.github.io/churchscreens/using/playlists/), [schedule](https://npbiblechurch.github.io/churchscreens/using/schedule/), [screens](https://npbiblechurch.github.io/churchscreens/using/screens/), [approvals](https://npbiblechurch.github.io/churchscreens/using/approvals/)
- **Running it:** [Docker](https://npbiblechurch.github.io/churchscreens/self-hosting/docker/), [configuration](https://npbiblechurch.github.io/churchscreens/self-hosting/configuration/), [storage](https://npbiblechurch.github.io/churchscreens/self-hosting/storage/), [email](https://npbiblechurch.github.io/churchscreens/self-hosting/email/), [backups](https://npbiblechurch.github.io/churchscreens/self-hosting/backups/)
- **Building on it:** [development setup](https://npbiblechurch.github.io/churchscreens/contributing/development/), the [product spec](spec/churchscreens-spec.md), and the [design system](design-system/README.md)

## Contributing

Issues and pull requests are welcome. The repo is an npm workspace:

```bash
npm ci
npm run dev:server   # API on http://localhost:8080 (needs MongoDB)
npm run dev:web      # admin app on http://localhost:5173 with hot reload
npm test             # unit and API tests (the API tests use MongoDB)
```

| Folder | What |
|---|---|
| `apps/server` | Fastify + MongoDB + Agenda: API, device protocol, media processing |
| `apps/web` | React + Tailwind admin app, and the browser player at `/player` |
| `packages/shared` | The timeline compiler shared by the server and the players |
| `clients/mac`, `clients/android-tv` | The Mac (SwiftUI) and Android TV (Kotlin) players |
| `design-system/` | Brand, tokens and the React component bundle |
| `docs/` | The documentation site ([docmd](https://docmd.io)) |

## License

[MIT](LICENSE). Use it, change it, run it for your church or for a hundred.
