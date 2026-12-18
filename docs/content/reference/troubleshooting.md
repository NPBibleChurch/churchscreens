---
title: "Troubleshooting"
description: "Answers to the most common problems with the server and admin."
---

# Troubleshooting

For problems on a player itself, see [Android TV troubleshooting](/android-tv/troubleshooting), [Mac player troubleshooting](/mac-player/troubleshooting), or the [browser player](/browser-player/setup#troubleshooting) page.

## A slide does not play

Work down this list. A slide plays only when **all** of these are true.

| Check | Where to look |
|---|---|
| It is **Live**, not Draft, Pending or Archived | **Slides** tabs. A pending slide needs approval. |
| It is **not paused** | A paused slide shows a pause marker. Choose **Resume**. |
| It is **inside its run window** | Open the slide: **Starts**, **Ends**, **Days**, **Times of day**. |
| It is **in a playlist**, by hand or by a tag rule | **Playlists**. |
| That playlist is **chosen by the schedule** for the screen | **Screens → Preview what it shows**. The **Chosen by** line says which rule won. |
| Its media has **finished processing** | **Media**. It must not say Processing or Failed. |

The preview is the fastest way to find the cause. See [How the schedule is decided](/reference/scheduling).

## The screen shows the wrong thing, or nothing

* Use **Preview what it shows** to see what the server thinks.
* If the preview is right, the player is behind: choose **Reload content**, or **Sync** in the player.
* If the preview is black, no playlist is chosen at that time: set a **default playlist** on the screen or the church.

## Uploads stay on "Processing"

The worker does the processing. Check it is running:

```bash
docker compose ps
docker compose logs --tail=100 worker
```

If the worker is stopped, start it. If it is running but slow, a large video may simply be converting. Heroku-style single containers need `RUN_WORKER=true`.

## An upload failed

The item shows the reason. Common causes: a corrupt or unsupported file, a Photoshop file with no preview and too many layers, or a full disk. Fix the cause and choose **Try again**. See [How uploads are processed](/reference/media-processing).

## Web page slides don't work

* The snapshot needs the headless-browser component. On [Heroku](/self-hosting/heroku#deploy-to-heroku-web-page-snapshots) it is left out by default.
* The page address must be public. Addresses on private networks are blocked. See [Security](/reference/security).
* Pages that need a login cannot be captured; ChurchScreens fetches them as a visitor.

## I can't sign in

* **Wrong password:** use **Email me a sign-in link** on the sign-in page.
* **No email arrives:** email may not be set up. The link is in the server log: `docker compose logs web | grep -i link`. See [Email](/self-hosting/email).
* **Too many attempts:** sign-in is rate-limited. Wait a minute and try again.
* **Lost the authenticator app:** use **Email me a sign-in link** (it does not ask for the second step), then turn two-step sign-in off and on again under **Your account**. This needs email to be set up.
* **Signed out suddenly:** `SESSION_SECRET` changed.

## The invitation link doesn't work

Invitations last 7 days and work once. Send a new one under **Settings → Members**. The link must point at your `PUBLIC_URL`; if it points at `localhost`, fix `PUBLIC_URL` and restart.

## "Screen is offline" emails

Sent to owners and admins when a screen misses its check-ins for more than two minutes during a scheduled block, once per outage. Check the Mac is on, awake and connected, and see [Mac player troubleshooting](/mac-player/troubleshooting#troubleshooting-the-mac-player-the-player-says-offline).

## The server won't start

Read the log: `docker compose logs web`. It stops with a message that names the problem. The common ones:

| Message says | Fix |
|---|---|
| `SESSION_SECRET` is missing, too short or the default | Set a random value of 32+ characters in `.env`. |
| Cannot connect to MongoDB | The database is down, or `MONGO_URL` is wrong. |
| `SELF_HOSTED=true` but more than one church | The database holds several churches. Use `SELF_HOSTED=false`. |
| Invalid value for a setting | The message names it. See [Configuration](/self-hosting/configuration). |

## Everything is slow

Check the server has enough CPU and memory (`docker stats`). Large video conversion competes with the web container on a small machine; see [Scaling](/self-hosting/scaling).

## Get help

Open an issue at [github.com/NPBibleChurch/churchscreens/issues](https://github.com/NPBibleChurch/churchscreens/issues). Include your version, what you did, and the relevant log lines with anything private removed.
