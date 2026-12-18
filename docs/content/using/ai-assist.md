---
title: "AI assist"
description: "Optional. Let a vision model read a flyer and suggest the title, subtitle, tags and end date."
---

# AI assist

AI assist is **off by default**. When an owner or admin connects an AI provider, the slide editor can read the graphic you pick and suggest the details, so a flyer that says "Fall Family Picnic, Saturday, October 18" becomes a titled, tagged slide that stops running after the event.

It only fills in blanks. You review everything, and nothing is saved until you press **Save draft**, **Publish** or **Submit for approval**.

## What it suggests

| Field | How it is filled |
|---|---|
| **Title** | The event or announcement name as printed. Replaces the file name only if you have not typed your own. |
| **Subtitle** | When and where, if the graphic says. Only if the field is empty. |
| **Tags** | Up to four. It prefers tags your church already uses. Only if you have not added any. |
| **End date** | If the graphic shows a date, the run window ends at the end of that day in your church's time zone. Only if the run window is still empty. Dates that already passed are ignored. |

Suggestions run when you choose a graphic. Press **Suggest details** to run it again. Livestreams are skipped, and for videos the model reads the poster frame.

## Connect a provider

::: steps
1. Open **Settings**, **General**, and find **AI assist** (owners and admins only).

2. Choose a **provider**, enter a **model** that can read images, and paste your **API key**.

3. Choose **Save AI settings**, then **Test connection**.
:::

You bring your own account, and your provider bills you for usage. A suggestion sends one small image of the graphic (about 960 pixels wide) and your existing tag names. Nothing else leaves your server.

| Provider | Notes |
|---|---|
| **Anthropic (Claude)** | Key from console.anthropic.com. |
| **OpenAI** | Key from platform.openai.com. |
| **Google (Gemini)** | Key from aistudio.google.com. |
| **Other (OpenAI-compatible)** | Enter the service's **Base URL**. Works with OpenRouter, Groq, Mistral, xAI, DeepSeek, Together, Azure-style gateways and local servers such as Ollama or LM Studio. The key is optional for local models. |

The API key is stored encrypted and is never sent back to the browser. After you save it, Settings shows only the last four characters. Leave the key blank when you edit other fields to keep the saved one. **Turn off** deletes it. The key is encrypted with the server's `SESSION_SECRET`, so if you ever change that secret, enter the API key again.

::: callout tip
Smaller, cheaper models read flyers well. A suggestion costs a fraction of a cent on most providers.
:::

### A model on your own network

The server will not call a private network address by default, the same rule that protects [web page slides](/reference/security). If your model runs on a machine at your church, set `ALLOW_PRIVATE_URLS=true` in the server's environment. See [Configuration](/self-hosting/configuration).

## If it does not work

| You see | Try |
|---|---|
| The provider rejected the API key | Paste the key again. Check it belongs to the provider you chose. |
| It did not recognize the model or the address | Check the model name and, for other providers, the base URL (it usually ends in `/v1`). |
| This model cannot read images | Choose a vision-capable model. |
| Limiting requests, or out of credit | Check the provider's billing page. |
| This file is still processing | Wait for the media item to finish processing. A new upload is retried for you. |

## With Planning Center

If you start a slide with [**From calendar**](/using/planning-center), AI assist treats the calendar event as the authority on the name, date and place, and only improves the wording and picks tags. When the event has an image, the model reads the flyer too. See [Planning Center](/using/planning-center).
