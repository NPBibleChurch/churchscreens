# Self-hosting ChurchScreens

One image runs in two roles: **web** (admin UI, API, device endpoints) and **worker** (media processing, URL snapshots, schedulers). `docker-compose.yml` runs both plus MongoDB.

```bash
cp .env.example .env        # set PUBLIC_URL and SESSION_SECRET (openssl rand -hex 32)
docker compose up -d --build
```

Open `PUBLIC_URL`. The first visitor creates the owner account at `/setup`; after that `/setup` is closed. Self-hosted mode serves one church and URLs have no `/orgs/:slug` prefix. Starting with `SELF_HOSTED=true` against a database that holds more than one organization refuses to boot rather than hide data.

## TLS

Put a reverse proxy in front and terminate TLS there. Caddy is the shortest path:

```
screens.example.org {
  reverse_proxy web:8080
}
```

Macs and browsers connect to `PUBLIC_URL`, so it must be the address they can reach. WebSockets (`/api/v1/events`, `/device/v1/socket`) must be proxied; Caddy and nginx with `proxy_set_header Upgrade` do this.

## Storage

Media lives under `/data/blobs` (a volume). For S3 or any S3-compatible store set `STORAGE_DRIVER=s3` and the `S3_*` variables from `.env.example`. Files are content-addressed (SHA-256), so moving between drivers is a copy of the `blobs/` tree.

## Email

Without SMTP the server prints invitation and magic links in its log. Set `SMTP_*` to send them, and approval notifications to admins.

## Backups

State is MongoDB plus the blob store.

```bash
docker compose exec mongo mongodump --archive --gzip > churchscreens-$(date +%F).archive.gz
docker run --rm -v churchscreens_churchscreens-data:/data -v "$PWD":/out alpine tar czf /out/blobs-$(date +%F).tgz /data
```

Restore with `mongorestore --archive --gzip --drop < file` and by unpacking the tarball into the volume.

## Upgrading

```bash
git pull && docker compose up -d --build
```

Indexes are created on boot; there are no manual migrations.

## Roles and scaling

`ROLE=web` serves traffic and, with `RUN_WORKER=true`, also runs jobs in-process (handy for a single small container). The compose file separates them so uploads and snapshot rendering never compete with requests. Run more workers with `docker compose up -d --scale worker=2` (Agenda locks jobs in MongoDB). Events between processes travel over a capped MongoDB collection, so no Redis is needed.

## Multi-tenant mode

`SELF_HOSTED=false` enables sign-up (`ALLOW_SIGNUP=true`), organization-prefixed URLs and the instance admin console at `/admin`.

## Release-signing for the Mac player

See [mac-player.md](mac-player.md#self-update).
