# ChurchScreens

Open-source, self-hostable digital signage for churches: scheduled announcement slides for lobby and hallway screens. Built for the everyday needs of a church: announcements, schedules and approvals, with no classroom or kids-ministry features.

## Status

Everything in the spec's v1 is built:

* **Server** (`apps/server`): Fastify + MongoDB + Agenda. Slides with run windows, playlists with tag rules, weekly and one-time schedules compiled per screen, the editor → admin approval workflow, device pairing and the device protocol, tus uploads with ffmpeg/sharp processing, URL snapshots, HLS stream slides, S3 or disk storage, audit log, API tokens, TOTP, magic links. One image, `ROLE=web|worker`.
* **Admin UI** (`apps/web`): React + Tailwind on the design system, light and dark, responsive.
* **Mac player** (`clients/mac`): SwiftUI menu-bar app that publishes a video-only (optionally with audio) NDI source or drives a full-screen display.
* **Android TV player** (`clients/android-tv`): Kotlin + Media3 app for Android TV / Google TV boxes and sticks. Same pairing flow and offline cache; plays straight to the TV's HDMI.

Screenshots of every screen and of the player are in `docs/screenshots/`.

## Quick start

```bash
cp .env.example .env     # set PUBLIC_URL and SESSION_SECRET
docker compose up -d --build
```

Then open `PUBLIC_URL`, create the owner account, install the [Mac player](https://npbiblechurch.github.io/churchscreens/mac-player/install/), and pair it from **Screens → Pair a screen**.

* **[Full documentation](https://npbiblechurch.github.io/churchscreens/)**: guides for everyone from volunteers to developers.
* [Self-hosting](https://npbiblechurch.github.io/churchscreens/self-hosting/docker/): TLS, storage, email, backups, scaling.
* [Mac player](https://npbiblechurch.github.io/churchscreens/mac-player/install/): install, ProPresenter setup, build and sign, updates.
* [Android TV player](https://npbiblechurch.github.io/churchscreens/android-tv/install/): sideload, pair, kiosk setup, troubleshooting.
* [Development](https://npbiblechurch.github.io/churchscreens/contributing/development/): running from source and the test commands.

## What's here

| Folder | What |
|---|---|
| `spec/churchscreens-spec.md` | The product and technical spec: Fastify + MongoDB + React/Tailwind server, the Mac NDI player into ProPresenter, scheduling, approval workflow, self-hosted mode, deployment. |
| `design-system/` | The ChurchScreens brand and design system: `README.md` (brand book), `tokens.json` / `tokens.css` (colours in light and dark, type, spacing, radius, shadows), `components/` (React bundle as `window.ChurchScreens`, stylesheet, types, a README and preview per component), `assets/Logos/` (arch mark, lockup, app icon). |
| `apps/server`, `apps/web`, `packages/shared`, `clients/mac`, `clients/android-tv` | The implementation. |
| `mockups/` | The admin UI mockups: Dashboard, Slides, Review slide and Schedule, each in light and dark, plus the shared sidebar. `ds/churchscreens/` is the copy of the design system they load. |

## Live versions

- Design system: https://claude.ai/artifact/39TT1baoTGqC8sMe58uAML
- Admin UI mockups: https://claude.ai/artifact/4mzbjFYjbxopX92r6KPMuw

The `.dc.html` mockup files are Claude Design canvas sources; they render in the canvas (open the link above). They are kept here as reference for building the real React screens.

## Using the design system in the app

Load `design-system/tokens.css`, then `design-system/components/bundle.css`, then `design-system/components/bundle.js` (needs React 18). Set `data-theme="light"` or `"dark"` on `<html>`. In the Tailwind config, map theme colours, spacing and radii to the CSS variables (`colors.pine = 'var(--pine)'`) instead of Tailwind's defaults.
