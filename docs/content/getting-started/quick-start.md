---
title: "Quick start"
description: "From nothing to a slide playing on a screen."
---

# Quick start

This walks you from a fresh install to a real slide playing on a real screen. Plan on about 30 minutes, most of it waiting for a download.

::: callout info "What you need"
* A computer or server that can run Docker (a small cloud server, a spare PC, or a Mac mini all work).
* A device to act as the screen: any computer with a web browser (the quickest way to try it), an Android TV or Google TV box, or a Mac (macOS 13 or newer).
* A TV or projector to show the picture on, or a ProPresenter setup. You can skip this for a first test and just use the on-screen preview.
:::

## 1. Start the server

::: steps
1. **Get the code and set two values**

   ```bash
   git clone https://github.com/NPBibleChurch/churchscreens.git
   cd churchscreens
   cp .env.example .env
   ```

   Open `.env` and set `PUBLIC_URL` to the address people will use (for example `https://screens.example.org`, or `http://192.168.1.50:8080` on a home network). Set `SESSION_SECRET` to a long random string: run `openssl rand -hex 32` and paste the result.

2. **Start it**

   ```bash
   docker compose up -d --build
   ```

   This starts three containers: the web server, a worker that processes uploads, and MongoDB. The first build takes a few minutes.

3. **Create your account**

   Open your `PUBLIC_URL` in a browser. The first visitor gets a setup page: enter your church's name, your name, email and a password. You become the **owner**. After this page is used once, it closes.
:::

For HTTPS, backups and email, see [Install with Docker](/self-hosting/docker). You can do those after you have seen it working.

## 2. Put up your first slide

::: steps
1. **Open Slides and choose New slide.**

   Pick a graphic from your computer: JPG, PNG, WebP, GIF or a Photoshop (`.psd`) file, or an MP4, MOV or WebM video. Don't have one yet? Choose [Design a slide](/using/slide-designer) instead and make one in the browser.

2. **Give it a title and a run window.**

   Under **Run window**, use a preset such as **Next 7 days**, or set **Starts** and **Ends** yourself. Leave it as **Always** if the slide has no end date.

3. **Publish it.**

   As an owner or admin, **Publish** makes it live straight away. Editors see **Submit for approval** instead; see [Review and approval](/using/approvals).
:::

![Editing a slide](/assets/img/slide-edit.png)

## 3. Make a playlist

A playlist is the loop a screen plays. Open **Playlists**, choose **New playlist**, name it (for example "Welcome loop") and add your slide. Tag rules let a playlist pull in every live slide with a tag, so you do not have to edit it each week. See [Playlists](/using/playlists).

## 4. Set up the screen

::: steps
1. **Open a player** on the device that will drive the screen. Pick the one that fits:

   * **Browser:** on any computer, open `https://your-server/player`. Nothing to install. See [Set up a browser screen](/browser-player/setup).
   * **Android TV or Google TV:** install the app on the box. See [Install and pair](/android-tv/install).
   * **Mac:** install the menu-bar app. See [Install and pair](/mac-player/install).

   The player shows a pairing code like `K7Q-4MX`.

2. **Pair it.** In the admin, go to **Screens → Pair a screen**, enter the code and give the screen a name such as "Lobby".

3. **Choose what it plays.** Open the screen, set its **Default playlist** to the playlist you made, and save.
:::

Within a few seconds the player downloads your slide and starts playing it. Choose **Preview what it shows** on the screen to watch the same picture from your browser.

![The screen preview](/assets/img/screen-preview.png)

## 5. Get the picture to the TV

How depends on the player:

* **Browser or Android TV.** Plug the device into the TV over HDMI. The player fills the screen. For a screen nobody touches, see [browser kiosk setup](/browser-player/setup) or [Android TV kiosk setup](/android-tv/kiosk).
* **Mac, to a display.** Plug a TV into the Mac, turn on the display output, and it fills the TV. See [Outputs](/mac-player/outputs).
* **Mac, as an NDI video source.** ProPresenter, vMix or OBS picks it up like a camera. See [Using it with ProPresenter](/mac-player/propresenter). The Mac can do both at once.

## Next

* [How it fits together](/getting-started/concepts) explains slides, playlists, schedules and screens in one page.
* [Your first week](/getting-started/first-week) is a checklist for going from a test to a Sunday morning.
