---
title: "Troubleshooting"
description: "Fixes for the Mac player: offline, NDI, display and permissions."
---

# Troubleshooting the Mac player

Start with **Log…** in the popover. It shows recent activity in plain language. The same log is uploaded to the server, so an admin can read it from **Screens → the screen → Recent device log**.

## The player says Offline

* **Is the server reachable?** Open your server address in the Mac's browser. If it does not load, the problem is the network or the server, not the player.
* **Is the address right?** Choose **Unpair**, then connect again with the exact address people use in a browser, including `https://`.
* **Is the clock right?** A Mac with a badly wrong date can fail secure connections. Turn on automatic date and time.

A player that cannot reach the server keeps playing its last schedule from its own disk. **Offline** here means it cannot *check in*, not that the screen is blank.

## NDI not available

The popover shows **NDI Tools aren't installed**.

* Install the free **NDI Tools** from [ndi.video](https://ndi.video/tools/) and relaunch the player.
* The player looks in `/usr/local/lib`, `/Library/NDI SDK for Apple` and inside NDI apps' `Frameworks` folders. If you installed NDI somewhere unusual, set the path before launching:

  ```bash
  CHURCHSCREENS_NDI_LIB=/path/to/libndi.dylib open -a "ChurchScreens Player"
  ```

## The NDI source doesn't show up in ProPresenter (or another receiver)

* **Local Network permission.** On the Mac running the player, open **System Settings → Privacy & Security → Local Network** and make sure **ChurchScreens Player** is on.
* **Same network.** Both Macs must be on the same subnet or VLAN. NDI uses mDNS to find sources, which does not cross routers.
* **Firewall.** Allow incoming connections for the player if macOS asks.
* **Is it on?** The **NDI** switch in the popover must be on, and the popover must show an NDI source name.

## Full-screen display is on but nothing shows

* The popover says **The chosen display isn't connected.** Plug the display in, or choose **Automatic**.
* The display is mirrored with your main screen. In **System Settings → Displays**, turn mirroring off.
* The window seems to cover the Dock or menu bar: on the display that has your menu bar, the window sits below the menu bar. For signage, use a dedicated second display.

## A screen shows the wrong slides

* Use **Preview what it shows** on the screen in the admin to see what the *server* thinks should play now ([Screens](/using/screens#screens-preview-what-a-screen-shows)).
* If the preview is right and the TV is wrong, choose **Sync** in the popover, or **Reload content** in the admin.
* If the preview is wrong, the schedule is the cause. See [How the schedule is decided](/reference/scheduling).

## A slide is skipped

A slide plays only when it is **published**, **not paused** and **inside its run window**, and when a playlist the schedule chose includes it. See [Troubleshooting](/reference/troubleshooting#troubleshooting-a-slide-does-not-play).

## The picture looks stretched or cropped

Set the screen's **Resolution** to the display's real size, and use **Fit** instead of **Fill** on slides whose text sits near the edge. See [Slides](/using/slides#slides-fill-or-fit).

## Which Mac is this?

Choose **Identify** (popover) or **Identify (flash name)** (admin). The screen's name appears over the picture for a few seconds.

## Still stuck

Open an issue at [github.com/NPBibleChurch/churchscreens/issues](https://github.com/NPBibleChurch/churchscreens/issues) with the text of **Log…**. Remove anything private first.
