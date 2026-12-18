---
title: "Scaling"
description: "Run more workers, and what to watch."
---

# Scaling

A single small server is enough for most churches. The default install already separates the **web** container (traffic) from the **worker** (heavy jobs), so a large upload or a video conversion never slows the admin down.

## Add workers

If a lot of media is uploaded at once, add workers:

```bash
docker compose up -d --scale worker=2
```

Jobs are locked in MongoDB, so two workers never do the same job. Raise `WORKER_CONCURRENCY` to let each worker run more jobs at a time (video conversion is CPU-heavy, so go slowly).

## One container, both roles

For a very small install (Heroku, a Raspberry Pi), run a single container with `ROLE=web` and `RUN_WORKER=true`. It serves traffic and runs jobs in the same process.

## No Redis needed

Live updates between processes (a screen's status reaching your browser, for instance) travel through a capped MongoDB collection. There is nothing extra to run.

## What to watch

| Symptom | Likely cause | What to do |
|---|---|---|
| Uploads stay at "processing" | The worker is busy or stopped | `docker compose logs worker`; add a worker |
| Admin is slow | The web container is starved | Give it more CPU and memory; check `docker stats` |
| Disk filling up | Media or scratch files | Check **Settings → Storage**; move to S3; see [Storage](/self-hosting/storage) |
| Many players reconnecting at once | A restart of the web container | Normal; they reconnect within seconds and keep playing meanwhile |

## How many screens?

Each player sends a small check-in every 30 seconds and keeps one connection open for instant updates. A single small container comfortably serves dozens of screens. Media downloads are the heavier part, and each file is fetched once per player, then cached. Putting media in object storage takes that load off your server entirely.
