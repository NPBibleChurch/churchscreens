---
title: "Security and privacy"
description: "How ChurchScreens protects your content, accounts and network."
---

# Security and privacy

ChurchScreens is built to be safe to put on the internet. This page explains what it does, and what is up to you.

## Accounts

* **Passwords** are stored as Argon2id hashes, never in plain text.
* **Sign-in links** are single-use and expire after 15 minutes. **Invitations** expire after 7 days.
* **Two-step sign-in** (authenticator app) can be switched on per person under **Your account**. See [Your account](/using/account). Note that an emailed **sign-in link** does not ask for the second step, so the security of that email account matters too.
* **Sign-in routes are rate-limited**, so passwords cannot be guessed by brute force.
* **Sessions** are signed with `SESSION_SECRET` and held in secure cookies. Keep that secret private. Rotating it signs everyone out.
* **Roles** limit what each person can do on the server, not just in the interface. See [Roles and permissions](/reference/permissions).

## API tokens and screens

* API tokens (`cspat_…`) are stored hashed; the server cannot show one again after creation. A token can never exceed its creator's role, and can be revoked at once.
* Each screen has its own token (`csdev_…`). **Unpairing** a screen invalidates it immediately; a stolen player device cannot keep downloading your content.

## Your content

* **Media is served through signed, expiring links**, so a link that leaks stops working. File names are checksums, which cannot be guessed.
* **Uploads are inspected by their contents**, not their name or claimed type. SVG, which can contain scripts, is refused.
* **Camera and location data is stripped** from the copies that screens use. Your original keeps it. Keep that in mind before making originals public.
* **Churches are isolated.** On a [multi-tenant](/self-hosting/multi-tenant) server, every query is scoped to one church, and a person only sees the churches they belong to.

## Web page snapshots and your network

A web page slide makes the **server** fetch a web address. To stop someone using that to reach things inside your network, ChurchScreens refuses addresses that point at **private or internal networks** (your router, other servers, cloud metadata addresses) and re-checks the address on every redirect. Only `http` and `https` addresses are allowed.

::: callout warning "If you really need an internal page"
There is a setting, `ALLOW_PRIVATE_URLS`, that lifts the block. It is intended only for development and testing. **Do not turn it on for a server that is reachable from the internet.**
:::

## Securing your server

| Do | Why |
|---|---|
| Serve it over **HTTPS** | Protects passwords and sessions. See [TLS](/self-hosting/tls). |
| Use a **long random `SESSION_SECRET`** | The server refuses to start in production with the default. |
| Keep the **bucket private** if you use S3 | ChurchScreens serves media through signed links itself. |
| **Back up** the database and media | See [Backups](/self-hosting/backups). |
| **Update** regularly | `git pull && docker compose up -d --build`. |
| Give people the **lowest role** that works | Most volunteers need Editor, not Admin. |
| **Revoke** tokens and remove members who leave | Take effect immediately. |
| Only expose what you need | The MongoDB port must not be reachable from the internet. The Docker Compose file does not publish it. |

## What leaves your server

Nothing, unless you set it up:

* **Email** goes to the SMTP provider you configure.
* **Storage** goes to the S3 bucket you configure.
* **Planning Center**, only if an admin connects it, is read-only: ChurchScreens fetches calendar events and never writes to Planning Center. Credentials (a personal access token, or OAuth tokens) are stored encrypted and never returned to the browser. The server only contacts Planning Center's own address with them, and event images are downloaded only from public addresses. See [Planning Center](/using/planning-center).
* **AI assist**, only if an owner or admin turns it on, sends a small copy of the graphic you picked to the AI provider they chose. The API key is stored encrypted and never returned to the browser. See [AI assist](/using/ai-assist).
* The server does not phone home, and there is no analytics. The web page snapshots use only the addresses you enter.

## Reporting a problem

If you find a vulnerability, please **do not post the details publicly**. Open an [issue](https://github.com/NPBibleChurch/churchscreens/issues) that says only that you have a security report, and a maintainer will arrange a private way to receive it.

## Public submission link, webhooks and import

* The [submission link](/using/submissions) is the only public write path. It accepts images only, re-checks every file by content, is rate limited, holds everything as pending, and uses a long random token that can be replaced at any time.
* [Webhook](/using/webhooks) addresses are encrypted at rest and never returned by the API. Outgoing calls refuse private network addresses, do not follow redirects, and time out after eight seconds. Generic JSON calls are signed with HMAC-SHA256.
* [Import](/using/backup) never uses file names from a zip as paths. Every file is re-validated and re-processed like an upload, and the manifest is schema-checked with size limits.

## Google sign-in

* Which church a sign-in is for is fixed when it starts and carried in a signed, ten-minute cookie in the same browser, along with a one-time nonce and a PKCE verifier. A callback without it is refused.
* The ID token is checked for issuer, audience, expiry, nonce and a verified email. The Workspace domain claim and the email address must both match the church's domain, so personal accounts and look-alike domains are refused.
* New accounts get the chosen default role, never Owner, and existing roles are never changed. The client secret is encrypted at rest and never sent to the browser.
* When Google sign-in is required, the server refuses password, emailed-link and password-invitation sign-ins for everyone but owners. Owners are exempt on purpose, as a way back in if Google is misconfigured.
