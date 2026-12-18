---
title: "Troubleshooting"
description: "Fixes for the Android TV player: pairing, offline, video and blank screens."
---

# Troubleshooting the Android TV player

Open the status panel (press **OK**) to see the connection and what is playing. The player also sends its log to the server, so an admin can read it from **Screens → the screen → Recent device log**.

## It says "That doesn't look like an address"

Type the address without spaces, as you would in a browser: `screens.example.org`, or `192.168.1.20:8080` on a local network.

## "Can't reach the server. Retrying…"

* Open the same address in a browser on a phone on the same Wi-Fi.
* Check the TV is on the right network and that the server's address works from it (a server on `localhost` is not reachable from a TV).
* Plain `http://` is allowed for servers on your network. Use `https://` for anything on the internet.
* Choose **Change server** to type the address again.

## The pairing code expired

Codes last 15 minutes. The player asks for a new one by itself, so the code on the screen is always the current one. If you typed the old one into **Pair a screen**, read the new code and try again.

## It paired but shows a black screen

* Make sure the screen has something scheduled **now**: check **Screens → the screen → Playing now** in the admin, and that the slides are approved.
* A screen with nothing scheduled shows black on purpose.
* Press **OK** and choose **Sync now**.

## Video is blank or stutters

* Wired Ethernet is more reliable than Wi-Fi for large video.
* 4K video is only used when the TV can decode it; otherwise the HD copy plays.
* If one file will not play, re-upload it as an MP4 (H.264) and check **Media → the file → Renditions**.

## It went back to the pairing code by itself

The screen was removed in the admin, or its device was revoked. Pair it again. The saved media is cleared so a different screen does not inherit it.

## It shows an old slide

It is probably offline and playing its saved schedule. The panel says **Offline, playing saved schedule**. When the network is back, it checks in and updates.

## I need to start over

Press **OK**, choose **Unpair**, and pair again. Or clear the app's data in **Settings → Apps → ChurchScreens → Clear data**.
