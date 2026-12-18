---
title: "Kiosk setup and start on boot"
description: "Make an Android TV device open the player by itself and stay on it."
---

# Kiosk setup and start on boot

A signage TV should show the schedule as soon as it has power, with nothing else to tap. Android TV has no single "kiosk" switch for apps outside the Play Store, so there are three levels. Pick the one that matches the device.

## 1. Start on boot (automatic)

The player asks Android to open it after the device starts. After you have opened the app once, restart the TV to check that it comes up on its own.

Newer Android versions limit apps that start by themselves. If your device shows the home screen instead, use level 2.

## 2. Make the player the home app

The player offers itself as a **home app**. When Android asks which home app to use, choose **ChurchScreens** and **Always**.

* On many devices: **Settings → Apps → Default apps → Home app**.
* On some TVs, a launcher manager or the home-button prompt is the only place to change it.

With the player as home, the device opens it on start and the **Home** button returns to it.

## 3. Full lock-down

The player does not lock the device by itself yet: **Back** is ignored while a schedule plays, but the **Home** button and the TV's own menus still work. If you need a screen nobody can leave, use your device's built-in kiosk or managed-launcher feature, or a fleet tool you already use, and set the player as the app it opens.

## Other things worth doing

* **Turn off sleep and screensaver:** **Settings → Device Preferences → Screen saver** (set to Never), and **Settings → Display** for any sleep timer. The player also asks Android to keep the screen on while it runs.
* **Set a fixed IP or a DHCP reservation** for the device so you can find it with `adb`.
* **Turn on HDMI-CEC** if you want the TV itself to switch on with the box, and check it on your model.
* **Give it a wired connection** if the TV has Ethernet. It makes video more reliable.

## Updating

Install a newer `ChurchScreensTV.apk` over the old one with `adb install -r`. The pairing and the saved media stay in place, as long as the new file is signed with the same key. Builds from the same release channel are.
