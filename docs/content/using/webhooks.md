---
title: "Webhooks and Slack"
description: "Post to Slack, Mattermost, Discord or your own tools when a slide needs approval, a screen goes offline, or an urgent message is sent."
---

# Webhooks and Slack

A webhook sends a short message to another tool when something happens. ChurchScreens can post to Slack and anything that reads the Slack format, or send signed JSON to your own tools.

## What can be announced

* A slide is waiting for approval, was approved, was sent back, or went live
* A screen went offline or came back online
* An urgent message was sent
* A file could not be processed

Messages say what happened and link to it. They never include passwords, keys or private details.

## Set up Slack

1. In Slack, open **Apps**, find **Incoming Webhooks** and add it to your workspace.
2. Choose the channel, such as #screens, and copy the **Webhook URL**.
3. In ChurchScreens, open **Settings**, then **Webhooks and Slack**, and choose **Add a webhook**.
4. Pick **Slack**, paste the address, and tick what you want to hear about.
5. Choose **Send a test**. A sample message should appear in the channel.

Mattermost and Rocket.Chat read the same format. For Discord, add `/slack` to the end of its webhook address.

## Generic JSON

Choose **Generic JSON** to send to your own tool. Each call is a POST with this shape:

```json
{ "event": "slide.submitted", "organization": { "name": "Grace Church" }, "data": { "title": "Fall Festival" }, "url": "https://screens.example.org/slides/…" }
```

When you create it, you are shown a signing secret once. Each call has an `X-ChurchScreens-Signature: sha256=<hex>` header: the HMAC-SHA256 of the raw request body using that secret.

## Delivery

Failed deliveries are retried twice, after 30 seconds and after 5 minutes. The last result shows on each webhook. The address is stored encrypted and is never shown again after you save it. Addresses must be https, and private network addresses are refused unless your server allows them.
