---
title: "Install and pair"
description: "Install the ChurchScreens Player on a Mac and connect it to your server."
---

# Install and pair

The **ChurchScreens Player** is a small menu-bar app for macOS. One Mac runs one player and drives one screen. It downloads your schedule, keeps a copy on its own disk, and plays it.

## What you need

* A Mac running **macOS 13 or newer** (Apple silicon or Intel). A Mac mini is a common choice.
* A network connection to your ChurchScreens server.
* For the **NDI** output: the free **NDI Tools** from [ndi.video](https://ndi.video/tools/). The player cannot ship NDI's software, so you install it once. The **full-screen display** output does not need it.

## Install

::: steps
1. **Download the app.** Get `ChurchScreensPlayer.dmg` from the [latest release](https://github.com/NPBibleChurch/churchscreens/releases/tag/mac-latest). It is rebuilt every time the code changes. Tagged releases are on the [releases page](https://github.com/NPBibleChurch/churchscreens/releases).
2. **Install it.** Open the disk image and drag **ChurchScreens Player** to **Applications**.
3. **Open it for the first time.** The build is not notarized by Apple, so macOS may refuse to open it with a double-click. **Right-click the app and choose Open**, then choose **Open** again. You only do this once.
4. **Install NDI Tools** if you want the NDI output.
:::

::: callout info "Why the warning?"
Apple charges for the developer certificate used to remove that warning. The app is open source and you can build it yourself; see [Build the Mac player](/contributing/mac-build). If your church has an Apple developer account, you can build a signed and notarized copy.
:::

The player appears as an icon in the menu bar and has no Dock icon.

## Connect to your server

::: steps
1. Click the menu-bar icon. The first time, it asks you to **Connect to your server**.
2. Enter your server's address, exactly as people reach it in a browser (for example `https://screens.example.org`), and choose **Connect**.
3. The popover now shows **Pair this screen** and a code like `QPV-V3Z`. The same code is drawn on every enabled output, so you can read it from the TV.
:::

![The pairing code on the output](/assets/img/player-pairing.png)

## Pair it

In the admin, go to **Screens → Pair a screen**, enter the code, and name the screen. See [Screens](/using/screens#screens-pair-a-screen). Within a few seconds the player's popover changes to show the screen name, what is playing, and its status.

::: callout tip "Start at login"
Tick **Launch at login** in the popover so the player starts after a restart or power cut. Set the Mac to start up automatically after a power failure (**System Settings → Energy**), and to never sleep, for a screen that runs unattended.
:::

## The popover

Click the menu-bar icon any time. It shows:

| Row | Meaning |
|---|---|
| **Online / Offline** | Whether the player is reaching the server. |
| **Screen**, **Now playing**, **Playlist** | The screen's name in the admin, the current slide and the current playlist. |
| **Outputs** | A switch for each output (**NDI** and **Full-screen display**), with its state. See [Outputs](/mac-player/outputs). |
| **Last sync**, **Cache** | When the player last checked the server, and how much it has stored. |
| **Preview** | Opens a window with a copy of what the outputs are showing. |
| **Identify** | Draws the screen's name over its outputs for a few seconds. |
| **Sync** | Checks the server right now instead of waiting. |
| **Launch at login** | Starts the player when you log in. |
| **Log…** | A window with recent activity. |
| **Unpair** | Disconnects this Mac from its screen. |

![Identify](/assets/img/player-identify.png)

## Works offline

The player keeps every file it needs on its own disk, in `~/Library/Application Support/ChurchScreens`, and checks each against its checksum. If the network drops or the server restarts, it carries on playing the last schedule it received and resumes syncing when the connection returns. A Sunday-morning network problem does not blank your screens.

## Move or replace a Mac

To put a screen on a different Mac, **Unpair** the old one (from the admin, under the screen's **Remote controls**, or from the player's popover), install the player on the new Mac, and pair it to the same screen. The schedule is kept; only the Mac changes.
