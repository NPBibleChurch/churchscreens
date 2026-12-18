---
title: "Install with Docker"
description: "Run ChurchScreens on your own server with Docker Compose."
---

# Install with Docker

ChurchScreens ships as one container image that runs in two roles, plus a MongoDB database. `docker-compose.yml` in the repository sets up all three.

| Container | Does |
|---|---|
| **web** | The admin website, the REST API, and the endpoints the Mac players talk to. |
| **worker** | Background work: processing uploads, taking web page snapshots, nightly schedule updates, offline alerts. |
| **mongo** | The database (MongoDB 7). |

## What you need

* A Linux server, or any machine that runs Docker, with **Docker** and **Docker Compose v2**.
* About 2 GB of memory and enough disk for your media. A church library of images and a few videos fits in tens of gigabytes.
* A **web address** for it (see [TLS](/self-hosting/tls)). For a quick test, `http://<server-ip>:8080` works.

## Install

::: steps
1. **Get the code.**

   ```bash
   git clone https://github.com/NPBibleChurch/churchscreens.git
   cd churchscreens
   ```

2. **Create your settings file.**

   ```bash
   cp .env.example .env
   ```

   Open `.env` and set these two values. Everything else is optional.

   | Variable | Set it to |
   |---|---|
   | `PUBLIC_URL` | The address people and Mac players use to reach the server, with no trailing slash, for example `https://screens.example.org`. It is used in emails and links. |
   | `SESSION_SECRET` | A long random string, at least 32 characters. Generate one with `openssl rand -hex 32`. |

   ::: callout warning "Keep SESSION_SECRET safe, and don't change it"
   It signs login sessions and media links. Changing it signs everyone out and invalidates links. The server refuses to start in production with the default value.
   :::

3. **Start it.**

   ```bash
   docker compose up -d --build
   ```

   The first run builds the image (a few minutes) and starts all three containers.

4. **Create the owner account.** Open your `PUBLIC_URL`. The first visitor sees a setup page: enter the church's name, your name, email and a password. You become the **owner**. After this, setup closes for good and new people join by invitation only.
:::

::: callout info "One church per server"
By default the server is in *self-hosted mode*: exactly one church, with no church name in the web addresses. To host several churches on one server, see [Multi-tenant mode](/self-hosting/multi-tenant).
:::

## Check it is healthy

```bash
docker compose ps                # web, worker and mongo should be "running"
curl -fs http://localhost:8080/healthz
docker compose logs -f web       # follow the logs
```

The health endpoint `/healthz` returns `{"ok":true}`. Docker also runs it as the container's health check.

## Next

::: steps
1. **Put HTTPS in front of it.** [TLS and reverse proxy](/self-hosting/tls).
2. **Set up email.** Without it, invitations and sign-in links appear only in the server log. [Email](/self-hosting/email).
3. **Decide where media lives.** Local disk by default. [Storage](/self-hosting/storage).
4. **Schedule backups.** [Backups and upgrades](/self-hosting/backups).
5. **Pair a screen.** [Install the Mac player](/mac-player/install).
:::

## Where things live

| What | Where |
|---|---|
| Database | Docker volume `mongo-data` |
| Uploaded media and temp files | Docker volume `churchscreens-data`, mounted at `/data` in the containers |
| Your settings | `.env` next to `docker-compose.yml` |

## Stop, start and remove

```bash
docker compose stop              # stop, keep everything
docker compose start             # start again
docker compose down              # remove containers, keep data
docker compose down -v           # remove containers AND data. Cannot be undone.
```
