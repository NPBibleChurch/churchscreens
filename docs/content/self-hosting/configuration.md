---
title: "Configuration"
description: "Every setting you can put in .env."
---

# Configuration

ChurchScreens is configured with environment variables. With Docker Compose, put them in the `.env` file next to `docker-compose.yml`. On other hosts (Heroku, Kubernetes) set them as that platform's config. The server checks them at start and refuses to run with an invalid value, with a clear message.

## Required

| Variable | Default | Meaning |
|---|---|---|
| `PUBLIC_URL` | `http://localhost:8080` | The public address of the server, no trailing slash. Used in emails, invitation links and media links. Mac players connect here. |
| `SESSION_SECRET` | an insecure dev value | At least 32 random characters. **Must be set in production**; the server will not start otherwise. |

## Mode

| Variable | Default | Meaning |
|---|---|---|
| `SELF_HOSTED` | `true` | `true`: one church, set up at `/setup`. `false`: [multi-tenant](/self-hosting/multi-tenant). A `true` server refuses to start if the database holds more than one church. |
| `ALLOW_SIGNUP` | `true` | Multi-tenant only. Whether anyone can create a new church. |
| `INSTANCE_ADMIN_EMAILS` | empty | Multi-tenant only. Comma-separated emails of people allowed to see all churches and set limits. |

## Database

| Variable | Default | Meaning |
|---|---|---|
| `MONGO_URL` | `mongodb://127.0.0.1:27017/churchscreens` | MongoDB connection string. Compose sets it to the bundled container. For MongoDB Atlas, use its `mongodb+srv://` string. |

## Storage

| Variable | Default | Meaning |
|---|---|---|
| `STORAGE_DRIVER` | `local` | `local` or `s3`. See [Storage](/self-hosting/storage). |
| `STORAGE_PATH` | `./data/blobs` | Where media is kept with the `local` driver. Docker uses `/data/blobs`. |
| `TMP_PATH` | `./data/tmp` | Scratch space for processing. Docker uses `/data/tmp`. |
| `S3_BUCKET` | | Bucket name (S3 driver). |
| `S3_REGION` | `auto` | Region. Use `auto` for Cloudflare R2. |
| `S3_ENDPOINT` | | Endpoint URL for S3-compatible services. Leave empty for AWS. |
| `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | | Credentials. |
| `S3_FORCE_PATH_STYLE` | `true` | Use path-style addressing. Most S3-compatible services want this. |

## Media processing

| Variable | Default | Meaning |
|---|---|---|
| `IMAGE_MAX_EDGE` | `3840` | The longest side, in pixels, of the playback copy of an image (640 to 7680). Originals are always kept. |
| `PROCESSING_MEMORY_MB` | detected | Memory available to the server, in MB. Video conversion picks lighter ffmpeg settings on small servers. It is read from the container's limit when unset; set it if detection is wrong. See [Media processing](/reference/media-processing). |
| `IMAGE_JPEG_QUALITY` | `82` | JPEG quality of playback images (50 to 95). |
| `FFMPEG_PATH`, `FFPROBE_PATH` | `ffmpeg`, `ffprobe` | Where the video tools are. The image includes them. |
| `WORKER_CONCURRENCY` | `1` | How many processing jobs run at once per worker. |

## Email

See [Email](/self-hosting/email) for what to set for each provider.

| Variable | Default | Meaning |
|---|---|---|
| `SMTP_HOST` | | Mail server. If empty, no email is sent and links are written to the log. |
| `SMTP_PORT` | `587` | Port. 465 uses implicit TLS; 587 uses STARTTLS. |
| `SMTP_USER`, `SMTP_PASS` | | Login. |
| `SMTP_FROM` | `ChurchScreens <no-reply@localhost>` | The From address. It must be one your provider allows you to send from. |

## Planning Center

Optional. Without these, an admin connects Planning Center with a personal access token in **Settings → Planning Center**. See [Planning Center](/using/planning-center).

| Variable | Default | What it does |
| --- | --- | --- |
| `PCO_CLIENT_ID`, `PCO_CLIENT_SECRET` | | The Client ID and Secret of an OAuth application you create at [api.planningcenteronline.com/oauth/applications](https://api.planningcenteronline.com/oauth/applications). When both are set, admins see a **Connect with Planning Center** button instead of the token fields. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | | A Google OAuth web client for [Sign in with Google](/using/google-sign-in). The redirect address is `PUBLIC_URL/api/v1/auth/google/callback`. Optional: a church can paste its own client in Settings instead. |
| `PCO_API_URL` | `https://api.planningcenteronline.com` | Only change this for testing against a mock. |

Register this redirect URI on the OAuth application, exactly: `PUBLIC_URL` followed by `/api/v1/pco/oauth/callback`, for example `https://screens.example.org/api/v1/pco/oauth/callback`. One application serves every church on a multi-tenant server.

## Process

| Variable | Default | Meaning |
|---|---|---|
| `ROLE` | `web` | `web` or `worker`. The compose file runs one of each from the same image. |
| `RUN_WORKER` | `false` | With `ROLE=web`, also run background jobs in the same process. Handy for a small single-container install such as [Heroku](/self-hosting/heroku). |
| `PORT` | `8080` | The port to listen on. |
| `HOST` | `0.0.0.0` | The address to listen on. |
| `LOG_LEVEL` | `info` | Log detail. |
| `NODE_ENV` | `development` | Set to `production` for real use. The Docker image sets it. |
| `ALLOW_PRIVATE_URLS` | `false` | Let web page snapshots, and an AI assist provider with a custom address, reach private network addresses. Leave off unless your AI model runs on your own network. See [Security](/reference/security). |

## A minimal production `.env`

```bash
PUBLIC_URL=https://screens.example.org
SESSION_SECRET=<output of: openssl rand -hex 32>

# Optional: email
SMTP_HOST=smtp.example.org
SMTP_PORT=587
SMTP_USER=screens@example.org
SMTP_PASS=<password>
SMTP_FROM="ChurchScreens <screens@example.org>"
```
