---
title: "Storage (disk, S3, R2)"
description: "Where uploaded media is kept and how to move it."
---

# Storage

Your uploads (originals, playback copies, thumbnails) are stored as files in a **blob store**. Names are the file's SHA-256 checksum, so identical files are stored once and a file can never be silently swapped for another. The database holds only the information about them.

## Local disk (the default)

With `STORAGE_DRIVER=local`, files live in `STORAGE_PATH`. In Docker that is `/data/blobs` inside the `churchscreens-data` volume. Nothing to configure. Back the volume up (see [Backups](/self-hosting/backups)).

This is the right choice for a single server.

## S3 and S3-compatible storage

Use object storage when you want your media off the server, easier backups, or you run on a platform without a persistent disk (Heroku, for example). It works with AWS S3, **Cloudflare R2**, Backblaze B2, MinIO, DigitalOcean Spaces and similar.

::: tabs
== tab "Cloudflare R2"
1. In Cloudflare, create an **R2 bucket** (for example `churchscreens`).
2. Create an **R2 API token** with *Object Read & Write* on that bucket. Note the **Access Key ID** and **Secret Access Key**, and your **account's S3 endpoint**, which looks like `https://<account-id>.r2.cloudflarestorage.com`.
3. Set:

   ```bash
   STORAGE_DRIVER=s3
   S3_BUCKET=churchscreens
   S3_REGION=auto
   S3_ENDPOINT=https://<account-id>.r2.cloudflarestorage.com
   S3_ACCESS_KEY_ID=<access key id>
   S3_SECRET_ACCESS_KEY=<secret access key>
   S3_FORCE_PATH_STYLE=true
   ```

R2 has no charge for data leaving it, which suits signage that re-downloads media.

== tab "AWS S3"
```bash
STORAGE_DRIVER=s3
S3_BUCKET=my-churchscreens-bucket
S3_REGION=us-east-1
S3_ACCESS_KEY_ID=<access key id>
S3_SECRET_ACCESS_KEY=<secret access key>
S3_FORCE_PATH_STYLE=false
```
Leave `S3_ENDPOINT` unset for AWS. Give the IAM user read, write, delete and list on the bucket.

== tab "MinIO / other"
```bash
STORAGE_DRIVER=s3
S3_BUCKET=churchscreens
S3_ENDPOINT=https://minio.example.org
S3_REGION=us-east-1
S3_ACCESS_KEY_ID=<access key id>
S3_SECRET_ACCESS_KEY=<secret access key>
S3_FORCE_PATH_STYLE=true
```
:::

Restart the containers after changing storage settings. **The bucket must be private.** ChurchScreens serves files itself through short-lived signed links, and never needs public access to the bucket.

## Moving between local disk and S3

Files are named by their checksum, so a move is a copy of the `blobs/` folder to or from the bucket (with `rclone`, `aws s3 sync`, or similar), keeping the same relative paths. Copy first, then switch the setting and restart, then check a few slides play. Keep the old copy until you are sure.

## How much am I using?

**Settings → Storage** in the admin shows the total and a breakdown by kind. Multi-tenant servers can give each church a storage limit; see [Multi-tenant mode](/self-hosting/multi-tenant).

## Temporary files

Processing uses scratch space in `TMP_PATH` (`/data/tmp` in Docker). It is cleaned up after each job. Make sure the volume has room for your largest video, a few times over.

## Browser players and CORS

The [browser player](/browser-player/setup) saves media in the browser so it can play offline. With S3 or R2 storage, the browser reads files straight from the bucket, so the bucket needs a CORS rule that allows `GET` from your ChurchScreens address (for example `https://screens.example.org`). Without it the browser player still works online, but it cannot save media. The Mac and Android players are not affected.
