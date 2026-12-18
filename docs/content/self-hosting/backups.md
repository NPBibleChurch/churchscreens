---
title: "Backups and upgrades"
description: "What to back up, how to restore, and how to upgrade safely."
---

# Backups and upgrades

## What to back up

ChurchScreens keeps state in two places. You need both.

| What | Where | Why |
|---|---|---|
| **The database** | MongoDB | Slides, schedules, people, settings, history. |
| **The media** | The blob store: the `churchscreens-data` volume, or your S3 bucket | The files themselves. |

Your `.env` is also worth keeping in a safe place (a password manager). Without `SESSION_SECRET` people are simply signed out, but your email and storage keys are there.

## Back up (Docker Compose)

```bash
# Database
docker compose exec -T mongo mongodump --archive --gzip > churchscreens-$(date +%F).archive.gz

# Media (local disk)
docker run --rm -v churchscreens_churchscreens-data:/data -v "$PWD":/out alpine \
  tar czf /out/blobs-$(date +%F).tgz /data
```

If you use S3 or R2, the bucket is your media backup: turn on **versioning**, or copy it to a second bucket on a schedule.

Run both from a cron job, copy the results off the server, and **test a restore once**. A backup you have never restored is a hope, not a backup.

```bash
# Example: every night at 2:15 AM
15 2 * * * cd /srv/churchscreens && ./backup.sh
```

If you use MongoDB Atlas, enable its built-in continuous backups instead.

## Restore

```bash
# Database
docker compose exec -T mongo mongorestore --archive --gzip --drop < churchscreens-2026-12-17.archive.gz

# Media (local disk): unpack into the volume
docker run --rm -v churchscreens_churchscreens-data:/data -v "$PWD":/in alpine \
  tar xzf /in/blobs-2026-12-17.tgz -C /
```

Then restart: `docker compose restart`. Screens pick up where they left off, because their cache is checked against checksums.

## Upgrade

```bash
cd churchscreens
git pull
docker compose up -d --build
```

Database indexes are created automatically when the server starts. There are no manual migration steps. Take a [backup](#backups-and-upgrades-back-up-docker-compose) first, and glance at the release notes on the [releases page](https://github.com/NPBibleChurch/churchscreens/releases).

The Mac players are updated separately. See [Updates](/mac-player/updates).

### Roll back

```bash
git checkout <previous-tag-or-commit>
docker compose up -d --build
```

If a new version changed the database in a way the old one cannot read, restore the backup you took before upgrading.

## Moving to a new server

1. Back up the database and the media on the old server.
2. Install ChurchScreens on the new one ([Install with Docker](/self-hosting/docker)) with the **same `SESSION_SECRET`** and a `PUBLIC_URL` pointing at the same address (or the new one, if the address changes).
3. Restore the database and the media.
4. Point your DNS at the new server. If the address is the same, the Mac players reconnect on their own. If it changed, use **Unpair** and connect them to the new address; their screens and schedules are kept.
