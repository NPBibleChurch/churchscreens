---
title: "TLS and reverse proxy"
description: "Put HTTPS in front of ChurchScreens."
---

# TLS and reverse proxy

Run ChurchScreens behind a reverse proxy that handles HTTPS. This keeps passwords and sign-in sessions private, and is needed for most people's browsers to trust the admin.

Everything uses `PUBLIC_URL`, so it must match the address you serve at. If you serve at `https://screens.example.org`, set `PUBLIC_URL=https://screens.example.org` and restart.

## Caddy (the short way)

Caddy gets and renews a free certificate for you. With the compose stack running on the same machine:

```text
# /etc/caddy/Caddyfile
screens.example.org {
  reverse_proxy localhost:8080
}
```

Point your domain's DNS at the server, reload Caddy, and you are done. WebSockets work without extra settings.

## nginx

```nginx
server {
  listen 443 ssl http2;
  server_name screens.example.org;
  # ssl_certificate / ssl_certificate_key: from certbot or your provider

  client_max_body_size 0;          # large video uploads
  proxy_request_buffering off;     # stream uploads instead of buffering them

  location / {
    proxy_pass http://127.0.0.1:8080;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header Upgrade $http_upgrade;       # WebSockets
    proxy_set_header Connection "upgrade";
    proxy_read_timeout 3600s;
  }
}
```

## Things the proxy must do

* **Pass WebSockets.** Two endpoints use them: `/api/v1/events` (live updates in the admin) and `/device/v1/socket` (the connection to each player). Without them everything still works, but changes reach your browser and the players more slowly: players fall back to checking for changes once a minute.
* **Allow large uploads.** Videos can be several gigabytes. Remove or raise any request size limit, and do not buffer the whole upload before forwarding it.
* **Send `X-Forwarded-Proto` and `X-Forwarded-For`.** The server trusts the proxy's headers for the client address and protocol.

## Cloudflare and other CDNs

You can put Cloudflare in front. Two things to know:

* Cloudflare's free plan limits request bodies to 100 MB, which blocks big video uploads through the proxy. Upload large videos via a **gray-cloud (DNS only)** hostname, or use a plan with a higher limit.
* Cloudflare blocks requests that look like scripts (for example Python's default user agent) with a 403. Send a normal `User-Agent` header from your own scripts when you use the [REST API](/reference/api).

## Home or church network only

If the server is only used inside your building, use plain `http://<server-ip>:8080` and set `PUBLIC_URL` to the same. Mac players on the network connect directly. Remember a Mac must be able to reach exactly the `PUBLIC_URL` you configured; a name that only resolves on your laptop will not work for the others.

## Check it

```bash
curl -I https://screens.example.org/healthz
```

You should see `HTTP/2 200`.
