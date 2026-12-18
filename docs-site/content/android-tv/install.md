---
title: "Install and pair"
description: "Put the ChurchScreens player on an Android TV or Google TV device and connect it to your server."
---

# Install and pair (Android TV)

The **ChurchScreens TV player** runs on Android TV and Google TV: Chromecast with Google TV, Nvidia Shield, Fire TV with Android TV firmware, many smart TVs, and inexpensive set-top boxes. It plays your schedule straight to the TV's HDMI, keeps a copy on the device, and keeps playing if the network drops.

It does the same job as the [Mac player](/mac-player/install) without a computer. It does not make an NDI source, so use the Mac player when you need to feed ProPresenter.

## What you need

* An Android TV or Google TV device on **Android 8.0 or newer**.
* A network connection to your ChurchScreens server.
* A way to install an app that is not in the Play Store. The easiest is `adb` from a computer on the same network.

## Install

::: steps
1. **Download the app.** Get `ChurchScreensTV.apk` from the [latest release](https://github.com/NPBibleChurch/churchscreens/releases/tag/android-tv-latest).
2. **Turn on developer options on the TV.** Open **Settings → System → About**, and click **Build** seven times. Then open **Settings → System → Developer options** and turn on **USB debugging** (some devices call it **Network debugging**).
3. **Install it from a computer.** Find the TV's IP address in **Settings → Network**, then run:

   ```bash
   adb connect 192.168.1.50:5555
   adb install -r ChurchScreensTV.apk
   ```

4. **Open it.** The app appears in the TV's app row as **ChurchScreens**.
:::

You can also copy the file to a USB stick and open it with a file manager app on the TV, after allowing **Install unknown apps** for that file manager.

## Connect to your server

::: steps
1. On the first screen, type your server's address exactly as people reach it in a browser, for example `screens.example.org`, and choose **Continue**. On a local network a number such as `192.168.1.20:8080` works too.
2. The screen shows **Pair this screen** and a code like `877-GJ3`.
3. On a computer, open **Screens → Pair a screen**, enter the code, name the screen, and choose its default playlist.
:::

![The pairing code on the TV](/assets/img/android-tv-pairing.png)

The TV starts downloading and then plays. The screen shows **Online** in **Screens** within a minute.

::: callout tip "Typing is slow with a remote"
The TV's on-screen keyboard works, and a voice or phone keyboard helps. If your server is on your network, `adb shell input text 192.168.1.20:8080` types it for you.
:::

## The status panel

Press **OK** (or **Menu**) on the remote while a slide is showing to open a small panel. It shows the connection, the server address, what is on screen now, how much media is saved, and the version.

![The status panel](/assets/img/android-tv-panel.png)

* **Sync now** checks the server straight away.
* **Unpair** forgets the server and shows the pairing code again.
* **Exit app** closes the player. **Back** does nothing while a schedule is playing, so nobody leaves it by accident.

The panel closes by itself after 30 seconds.

## Controls from the server

From **Screens → the screen**, the usual commands work: **Identify** (shows the screen's name for a few seconds), **Reload** (fetch everything again) and **Restart**. If you remove the screen in the admin, the TV goes back to the pairing code.

## What it plays

| | |
|---|---|
| Images | Fit the screen as the slide says (fill, or show whole). Large images are decoded at screen size. |
| Video | Plays with Media3 (ExoPlayer). H.264 is used everywhere; the 4K version is chosen only if the TV can decode it. |
| Live streams (HLS) | A stream **takeover** wins while it plays. If the stream fails, the playlist shows for 30 seconds and the player tries again. |
| Web pages | A snapshot image is shown, the same as the Mac player. |
| Audio | Plays only if the screen's audio setting is on. |

## Next

* [Kiosk setup and start on boot](/android-tv/kiosk)
* [Troubleshooting](/android-tv/troubleshooting)
