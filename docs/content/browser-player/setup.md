---
title: "Set up a browser screen"
description: "Turn any computer, Raspberry Pi or smart TV with a web browser into a ChurchScreens screen."
---

# Set up a browser screen

The **browser player** is a web page. Open it on any device with a modern browser, pair it once, and it plays your schedule full screen. There is nothing to install, so it is the quickest way to try ChurchScreens and a cheap way to run a screen: a Raspberry Pi, an old laptop, a mini PC, a Chromebox, or a smart TV with a built-in browser.

It does not make an NDI source. Use the [Mac player](/mac-player/install) when you need to feed ProPresenter.

## Open it

Go to `/player` on your ChurchScreens server, for example `https://screens.example.org/player`. You do not need to sign in on that device.

::: steps
1. The page shows **Pair this screen** and a code like `UDD-KC4`.
2. On a computer, open **Screens → Pair a screen**, enter the code, name the screen and choose its default playlist.
3. The player starts within a few seconds.
:::

![The pairing code in a browser](/assets/img/browser-player-pairing.png)

Press **F** (or double-click) for full screen. Press **I** to show or hide a small panel with the connection, what is playing, how much media is saved, **Sync now** and **Unpair**.

![The status panel](/assets/img/browser-player-panel.png)

The pairing is remembered by that browser profile. If you clear the browser's site data, it asks to be paired again.

## Run it as a dedicated screen

For a screen nobody touches, start the browser by itself in kiosk mode and point it at the player.

**Chrome or Chromium (Windows, Linux, Raspberry Pi, ChromeOS):**

```bash
chromium-browser --kiosk --autoplay-policy=no-user-gesture-required https://screens.example.org/player
```

The `--autoplay-policy` option lets video with sound start without anyone clicking. Add the command to the device's startup (for example an autostart entry on Raspberry Pi OS, or a login item on a mini PC).

**Anything else:** open the page, press **F** for full screen, and leave it. Turn off the device's sleep and screen saver. The player asks the browser to keep the screen awake, but not every browser allows it.

## What it supports

| | |
|---|---|
| Images and video | Fit as the slide says (fill, or show whole). H.264 video plays in every current browser. |
| Live stream takeover | Plays an HLS stream when one is live. Safari plays it directly; other browsers use a small built-in player that loads only when a stream is needed. If the stream fails, the playlist shows for 30 seconds and it tries again. |
| Sound | Off by default, because browsers block sound until someone interacts with the page. Use the kiosk option above, or click the page once. The screen's **audio** setting must be on. |
| Commands | **Identify**, **Reload** and **Restart** from **Screens** work. |
| Offline | The player saves the schedule and media in the browser, and keeps playing if the network drops. |

## Offline playback and storage

The player saves media in the browser's own storage so it can keep playing offline. When your server keeps files on its own disk, this works with no setup.

If your server stores media on **S3 or Cloudflare R2**, the browser must be allowed to read those files from your server's address. Add a CORS rule on the bucket that allows `GET` from your ChurchScreens address. Without it, the player still plays online but cannot save media, and the status panel says **Not saved (storage host blocks it)**. See [Storage](/self-hosting/storage).

## Troubleshooting

* **It shows the pairing code again.** The screen was removed in the admin, or the browser's site data was cleared. Pair it again.
* **Black screen.** Nothing is scheduled right now. Check **Screens → the screen → Playing now**, and that slides are approved.
* **Video has no sound.** Click the page once, or use the kiosk option, and check the screen's audio setting.
* **A Raspberry Pi stutters on 4K.** Set the screen's resolution to 1920×1080 in **Screens**. Older Pis cannot decode 4K H.264 smoothly.
