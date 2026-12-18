---
title: "Outputs: NDI and display"
description: "Send the picture to a video receiver, a TV or both."
---

# Outputs: NDI and display

The player can send its picture two ways. Both can run at the same time, and each has its own switch in the popover.

| Output | Best for | Needs |
|---|---|---|
| **NDI** | ProPresenter, vMix, OBS, a hardware decoder, or any video switcher on your network | NDI Tools installed |
| **Full-screen display** | A TV or projector plugged straight into the Mac | A second display, ideally |

NDI is on by default. The full-screen display is off by default.

## NDI

NDI sends video over your normal network, so a receiver anywhere on it can pick the picture up, with no extra cables.

The source is named **`CHURCHSCREENS (<screen name>)`**. A screen called "Lobby" appears as `CHURCHSCREENS (Lobby)`. In the popover you can see the name and whether any receivers are connected.

* The picture is video only by default. To send sound too, switch **Send audio** on in the screen's settings in the admin ([Screens](/using/screens#screens-settings)). Audio goes out as 48 kHz stereo.
* The receiving app does its own scaling, so match the screen's **Resolution** to what the receiver expects.

### If NDI isn't available

The popover says **NDI Tools aren't installed. Get them free from ndi.video, then relaunch.** Install NDI Tools and reopen the player. If it still cannot find NDI, see [Troubleshooting](/mac-player/troubleshooting#troubleshooting-the-mac-player-ndi-not-available).

### Using NDI across Macs

Both Macs must be on the same network and subnet (or VLAN), because NDI finds sources by local discovery. macOS may ask whether the player may find devices on your local network. Choose **Allow**.

## Full-screen display

Turns a connected display into the screen: a borderless window fills it with the picture.

::: steps
1. In the popover, switch on **Full-screen display**.
2. Under **Display**, leave **Automatic** or pick a specific display.
:::

**Automatic** uses the first display that is not the one holding your menu bar. If the player cannot find the display you chose, the popover says **The chosen display isn't connected.** Plug it in, or choose **Automatic**. The window follows displays being connected and disconnected, so unplugging the TV does not crash anything.

::: callout tip "Use a dedicated display"
On the display that carries the menu bar, the full-screen window sits *below* the menu bar so you can still reach the menu. For signage, a dedicated second display is the cleaner setup. The display output is silent; use NDI if you need sound.
:::

## Choosing between them

* **A TV in the lobby, nothing else:** use **Full-screen display** only.
* **ProPresenter drives the screens at church:** use **NDI** only. See [Using it with ProPresenter](/mac-player/propresenter).
* **Both:** the same Mac can feed ProPresenter over NDI for Sunday morning and fill a lobby TV directly the rest of the week.
