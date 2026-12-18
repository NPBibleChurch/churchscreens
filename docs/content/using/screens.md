---
title: "Screens"
description: "Pair, name, group and control your screens."
---

# Screens

A **screen** is one output that plays your schedule: usually a TV or projector driven by a player: the [Android TV player](/android-tv/install), the [browser player](/browser-player/setup) on any computer or Raspberry Pi, or the [Mac player](/mac-player/install).

![The screens page](/assets/img/screens.png)

Each card shows the screen's size and frame rate, whether it is **Online**, **Offline** or **Not paired**, what is **Now playing**, which **Playlist** is chosen, its **Output** (for example NDI, or Browser 1920×1080) and when it was **Last seen**. Select a card to open its settings.

## Pair a screen

Pairing links a player to a screen in the admin. You only do it once per device.

::: steps
1. On the device, open the player and connect it to your server. It shows a **pairing code** such as `K7Q-4MX`. See [browser](/browser-player/setup), [Android TV](/android-tv/install) or [Mac](/mac-player/install).
2. In the admin, go to **Screens → Pair a screen**.
3. Enter the six-character **Pairing code** and a **Screen name** (for example "Lobby"). If you have groups, you can pick one.
4. Choose **Pair screen**.
:::

![Pairing a screen](/assets/img/screen-pair.png)

Codes last 15 minutes. If yours expired, the player shows a fresh one. Pairing needs an admin session.

## Settings

Select a screen to open its settings.

![Screen settings](/assets/img/screen-detail.png)

| Setting | What it does |
|---|---|
| **Name** | What you call this screen everywhere in the admin. |
| **Default playlist** | What plays between scheduled blocks. See [Schedule](/using/schedule). |
| **Resolution** | **1280 × 720 (HD)**, **1920 × 1080 (Full HD)** or **3840 × 2160 (4K)**. Match your display. The player scales graphics to this size. |
| **Frame rate** | **30 fps** or **60 fps**. 30 is right for slides; use 60 only for smooth motion video. |
| **Send audio** | Off by default (video only). Turn it on to play a slide video's sound: through the device on Android TV and in the browser, and in the NDI output on the Mac. The Mac's full-screen display output is always silent. |
| **Location** | Which of your [locations](/using/people#people-and-roles-locations) it belongs to (shown if you have any). |
| **Group** | Which screen group it is in (shown if you have any). |

The top of the dialog shows the player's health: **Output**, **Frame rate**, **Thermal** (whether a Mac is running hot; the Mac player reports it), **Cache** used, and **Disk free**.

## Remote controls

Under **Remote controls**:

* **Identify (flash name)** draws the screen's name over its output for a few seconds. Use it to find out which TV is which.
* **Reload content** makes the player re-download its schedule and files.
* **Restart player** restarts the player app.
* **Unpair** disconnects the device. It stops playing and shows a new pairing code. The screen and its schedule stay in the admin, so you can pair a replacement device to the same screen.

**Recent device log** shows the player's latest activity. It is the first place to look when something misbehaves.

## Preview what a screen shows

**Preview what it shows** opens a live copy of the screen in your browser, drawn from the same schedule the player gets.

![The screen preview](/assets/img/screen-preview.png)

* **On screen** lists the slide, the playlist, **Chosen by** (which rule picked it), the position in the loop, and the block it belongs to.
* **Pause**, **Previous slide** and **Next slide** let you step through.
* **1×**, **10×** and **60×** fast-forward time.
* **Show me** takes any date and time, so you can check Sunday morning on a Thursday. The shortcut buttons jump to **Sunday 9:45 AM**, **Sunday 11:00 AM** and **Tomorrow 9 AM**. **Following now** returns to the present.
* The bar underneath shows the next 14 days, so you can see where the schedule changes.
* **Full screen** fills your display, handy for a quick look at a real TV.

## Groups

Groups let you schedule several screens at once. Choose **Groups**, add a name (for example "Lobby displays"), and assign screens to it from each screen's settings. A schedule block applied to the group covers every screen in it. A block set on a single screen still beats a group block. See [Schedule](/using/schedule).

## Offline alerts

If a screen stops checking in for two minutes while it is in the middle of a scheduled block, ChurchScreens emails the owners and admins. It sends one email per outage, not one every minute. This needs [email](/self-hosting/email) set up.

## Delete a screen

**Delete** in the screen's settings removes it and its schedule entries. To move a screen to a new Mac, use **Unpair** instead and pair the new Mac.
