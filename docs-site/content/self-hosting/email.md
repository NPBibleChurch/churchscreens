---
title: "Email"
description: "Set up outgoing email for invitations, sign-in links, approvals and offline alerts."
---

# Email

ChurchScreens sends a few emails. All of them are optional, and everything works without them, but they make the system much nicer to use.

| Email | Sent to | When |
|---|---|---|
| **Invitation** | The person you invite | You invite someone under **Settings → Members**. |
| **Sign-in link** | The person asking | Someone chooses **Email me a sign-in link**. |
| **Slide submitted** | Admins | An editor submits a slide or an edit. |
| **Slide approved** / **Changes requested** | The editor who submitted it | An admin decides. |
| **Screen is offline** | Owners and admins | A screen stops checking in during a scheduled block. |

The emails are HTML, in the ChurchScreens design, with a plain-text version for mail apps that need it.

## Without email

If `SMTP_HOST` is not set, nothing is sent. Instead:

* The server **writes each email, including its links, to its log** (`docker compose logs web`).
* **Invitations** also show you the link in the admin, so you can copy it and send it yourself.

This is fine for trying things out. For real use, set up an SMTP provider.

## Settings

| Variable | Meaning |
|---|---|
| `SMTP_HOST` | Your provider's mail server. Setting this turns email on. |
| `SMTP_PORT` | `587` (STARTTLS, the usual) or `465` (implicit TLS). |
| `SMTP_USER`, `SMTP_PASS` | The login your provider gives you. |
| `SMTP_FROM` | The From line, for example `ChurchScreens <screens@example.org>`. It must be an address or domain your provider has verified for you. |

Restart the containers after changing them.

## Providers

::: tabs
== tab "Postmark"
Postmark is built for this kind of system email and has a free tier.

1. Create a **Server** in Postmark and verify your **sender address or domain** (Sender Signatures, or Domains for better delivery with DKIM and Return-Path).
2. Open the server's **API Tokens** and copy the **Server API token**.
3. Set:

   ```bash
   SMTP_HOST=smtp.postmarkapp.com
   SMTP_PORT=587
   SMTP_USER=<server API token>
   SMTP_PASS=<the same server API token>
   SMTP_FROM="ChurchScreens <screens@yourdomain.org>"
   ```

Postmark uses the same token for the user name and the password. A new Postmark account may need approval before it can send to addresses outside your own domain.

== tab "Gmail / Google Workspace"
Fine for a small church sending a handful of emails.

1. Turn on **2-Step Verification** on the Google account.
2. Create an **App password** at [myaccount.google.com/apppasswords](https://myaccount.google.com/apppasswords).
3. Set:

   ```bash
   SMTP_HOST=smtp.gmail.com
   SMTP_PORT=587
   SMTP_USER=you@yourchurch.org
   SMTP_PASS=<the 16-character app password>
   SMTP_FROM="ChurchScreens <you@yourchurch.org>"
   ```

Gmail rewrites the From address to the account's own, and limits how many messages you can send per day. Use a dedicated provider if you outgrow it.

== tab "Other SMTP"
Any provider that gives you an SMTP host, port, user and password works: Amazon SES, SendGrid, Mailgun, Brevo, Fastmail, your web host's mail server and so on. Use the values it gives you for the variables above, and make sure `SMTP_FROM` is allowed by that provider.
:::

## Test it

1. Invite a second email address of yours under **Settings → Members**.
2. Check it arrives, and the link opens the sign-up page.
3. If nothing arrives, run `docker compose logs web | grep -i mail`. A line starting **mail failed** shows the provider's reason, such as a wrong password or an unverified sender.

::: callout tip "Deliverability"
Emails from a domain with **SPF**, **DKIM** and **DMARC** set up are far less likely to land in spam. Postmark and the other providers walk you through adding the DNS records.
:::

## A note on privacy

The emails contain only what they need: the slide title, who acted and a link. They never include the media itself.
