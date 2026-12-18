---
title: "REST API"
description: "Automate ChurchScreens with API tokens."
---

# REST API

Everything the admin can do goes through a JSON REST API, so you can script it: create slides from another system, publish a weekly bulletin, read screen status into a dashboard.

Your server serves **interactive API documentation** at **`/api/docs`** (for example `https://screens.example.org/api/docs`), generated from the code, with every route, field and example. Use it as the complete reference. This page covers the basics.

## Create a token

::: steps
1. Go to **Your account → API tokens** (or **Settings → API tokens**) and choose **Create token**.
2. Give it a **name** (what it is for) and a **role**. Choose the lowest role that works: **Editor** to create slides, **Admin** to also approve them.
3. **Copy the token.** It starts with `cspat_`. It is shown **once**; if you lose it, create another.
:::

A token can never have a higher role than the person who created it. You can revoke a token at any time and the change is immediate. Everything a token does is recorded in the [audit log](/using/people#people-and-roles-audit-log) under the token's name.

## Make a request

The base address is `/api/v1`. Send the token as a bearer token.

```bash
curl -s https://screens.example.org/api/v1/slides \
  -H "Authorization: Bearer cspat_xxxxxxxx" \
  -H "User-Agent: my-script/1.0"
```

::: callout info "Multi-tenant servers"
On a [multi-tenant](/self-hosting/multi-tenant) server, church-specific routes carry the church's slug: `/api/v1/orgs/<slug>/slides`. The `/api/docs` page shows the exact paths for your server.
:::

::: callout tip "Behind Cloudflare?"
Cloudflare may block requests that use a script library's default `User-Agent` (such as Python's). Send your own, like `my-script/1.0`.
:::

## Common tasks

### List live slides

```bash
curl -s "https://screens.example.org/api/v1/slides?status=published" \
  -H "Authorization: Bearer $TOKEN"
```

### Upload an image or video

Send the file as a multipart form to `POST /api/v1/assets`. The server processes it in the background; poll the item until its status is `ready`.

```bash
curl -s -X POST https://screens.example.org/api/v1/assets \
  -H "Authorization: Bearer $TOKEN" \
  -F "file=@easter.jpg" -F "name=Easter Sunday"
```

For very large videos, the open **tus** protocol at `/api/v1/uploads` lets an upload resume after a dropped connection (the admin uses it). A tus client library such as `tus-js-client` handles it. The same endpoint also registers a web page or livestream from JSON; see `/api/docs`.

### Create a slide

```bash
curl -s -X POST https://screens.example.org/api/v1/slides \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{
        "title": "Easter Sunday",
        "assetId": "<id of an uploaded image>",
        "fit": "fill",
        "tags": ["lobby", "easter"]
      }'
```

A slide created by an **Editor** token is a draft. Submit it with `POST /slides/{id}/submit`; an **Admin** token can `publish` it straight away.

### Pause, resume, archive

```bash
curl -s -X POST https://screens.example.org/api/v1/slides/$ID/pause  -H "Authorization: Bearer $TOKEN"
curl -s -X POST https://screens.example.org/api/v1/slides/$ID/resume -H "Authorization: Bearer $TOKEN"
curl -s -X POST https://screens.example.org/api/v1/slides/$ID/archive -H "Authorization: Bearer $TOKEN"
```

The other actions are `submit`, `approve`, `reject`, `publish` and `restore`.

### Check what a screen is playing

```bash
curl -s "https://screens.example.org/api/v1/screens/$SCREEN_ID/preview?at=2026-12-20T10:00:00Z" \
  -H "Authorization: Bearer $TOKEN"
```

### Send a command to a screen

```bash
curl -s -X POST https://screens.example.org/api/v1/screens/$SCREEN_ID/commands \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"command":"identify"}'
```

Commands are `identify`, `reload` and `restart`.

## Resources at a glance

| Resource | Routes |
|---|---|
| Slides | `GET/POST /slides`, `GET/PATCH/DELETE /slides/{id}`, `POST /slides/{id}/{submit,approve,reject,publish,pause,resume,archive,restore}`, `POST /slides/bulk`, `GET /slides/calendar` |
| Media | `GET/POST /assets`, `GET/PATCH/DELETE /assets/{id}`, `GET /assets/{id}/renditions`, `POST /assets/{id}/reprocess`, tus uploads at `/uploads` |
| Playlists | `GET/POST /playlists`, `GET/PUT/DELETE /playlists/{id}`, `GET /playlists/{id}/preview` |
| Schedules | `GET/POST /schedules`, `PUT/DELETE /schedules/{id}` |
| Screens | `GET/POST /screens`, `POST /screens/pair`, `GET/PATCH/DELETE /screens/{id}`, `GET /screens/{id}/{timeline,preview,logs}`, `POST /screens/{id}/{commands,revoke}` |
| Groups | `GET/POST /screen-groups`, `PATCH/DELETE /screen-groups/{id}` |
| Church | `GET/PATCH /org`, `GET /dashboard`, `GET /storage`, `GET /audit` |
| People | `GET /members`, `PATCH/DELETE /members/{userId}`, `POST /members/invitations`, `GET/POST /locations`, `PATCH/DELETE /locations/{id}` |
| Tokens | `GET/POST /tokens`, `DELETE /tokens/{id}` |

## Things only the API can do

A few settings have no control in the admin yet:

* **Livestream takeover:** a schedule block's `streamAssetId`.
* **Location time zone:** a location's `timezone`.
* **Limiting a member to certain locations:** a member's `locationIds`.

## Errors

Errors are JSON with a `statusCode`, an `error` code and a plain-language `message`. `401` means a missing or revoked token, `403` means the token's role is too low, `404` is not found (or not in your church), `422` means the data failed validation. Sign-in routes are rate-limited; if you receive `429`, wait and retry.

## The player API

Mac players talk to a separate set of routes at `/device/v1`, using a per-screen token (`csdev_…`) given out at pairing. They are not meant for scripts, but they are documented in `/api/docs` too.
