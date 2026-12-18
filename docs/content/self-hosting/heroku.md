---
title: "Deploy to Heroku"
description: "Run ChurchScreens on Heroku with MongoDB Atlas and object storage."
---

# Deploy to Heroku

Heroku is a good fit if you do not want to run a server yourself. Two things differ from the Docker setup: Heroku has **no persistent disk**, and the app runs as a single dyno. So you use **MongoDB Atlas** for the database and **S3-compatible storage** (such as Cloudflare R2) for media.

## What you need

* A Heroku account and the [Heroku CLI](https://devcenter.heroku.com/articles/heroku-cli).
* A **MongoDB Atlas** cluster (the free tier is fine to start). Create a database user and note its connection string.
* An **S3-compatible bucket**: see [Storage](/self-hosting/storage). Cloudflare R2 works well.
* Optional: an SMTP provider for [email](/self-hosting/email), and a domain.

## Deploy

The repository includes a `heroku.yml`, so Heroku builds the Docker image itself.

::: steps
1. **Create the app on the container stack.**

   ```bash
   heroku create my-church-screens --stack container
   ```

2. **Set the configuration.**

   ```bash
   heroku config:set -a my-church-screens \
     PUBLIC_URL=https://my-church-screens.herokuapp.com \
     SESSION_SECRET=$(openssl rand -hex 32) \
     NODE_ENV=production \
     RUN_WORKER=true \
     MONGO_URL='mongodb+srv://USER:PASSWORD@cluster.example.mongodb.net/churchscreens' \
     STORAGE_DRIVER=s3 S3_BUCKET=churchscreens S3_REGION=auto \
     S3_ENDPOINT=https://<account-id>.r2.cloudflarestorage.com \
     S3_ACCESS_KEY_ID=... S3_SECRET_ACCESS_KEY=...
   ```

   `RUN_WORKER=true` makes the web dyno also do the background jobs, so you need only one dyno.

3. **Allow Heroku to reach Atlas.** Heroku's outgoing addresses change, so in Atlas **Network Access** you generally need to allow `0.0.0.0/0` (anywhere) and rely on the database password. Use a strong one, or a dedicated Heroku add-on with a static IP if you need tighter rules.

4. **Push and open it.**

   ```bash
   git push heroku main
   heroku open -a my-church-screens
   ```

5. **Create the owner account** on the first visit, as in the [Docker install](/self-hosting/docker#install-with-docker-install).
:::

### Deploy from GitHub instead

In the Heroku dashboard, open the app's **Deploy** tab, connect the GitHub repository, and turn on **Automatic deploys** for `main`. Every push then deploys itself. If you do this, do not also `git push heroku main`.

## Custom domain

```bash
heroku domains:add screens.example.org -a my-church-screens
```

Heroku shows you a DNS target to point a `CNAME` at. Then update `PUBLIC_URL` to the new address and restart the app (`heroku restart`). Heroku issues the HTTPS certificate for you. If the domain is behind Cloudflare, see the notes in [TLS](/self-hosting/tls#tls-and-reverse-proxy-cloudflare-and-other-cdns).

## Web page snapshots

Taking pictures of web pages needs a headless browser, which makes the image large. `heroku.yml` leaves it out (`INSTALL_BROWSER: "false"`), so **web page slides are unavailable by default on Heroku**. Images, videos, designed slides and livestream links all work. To enable web pages, set `INSTALL_BROWSER` to `"true"` in `heroku.yml` and redeploy; expect a bigger image and more memory use.

## Good to know

* **One dyno.** Sleeping dynos (on the cheapest plans) make the admin slow to open and can delay schedule updates. Use a plan that does not sleep so players can always check in.
* **Big uploads** go through Heroku's router. Videos of a few hundred megabytes are fine; very large files may be slow. Upload them from a fast connection.
* **No disk.** Never rely on files written to the dyno; they vanish on every restart. This is why storage must be S3.
* **Backups** are Atlas's backups plus your bucket. See [Backups](/self-hosting/backups).
