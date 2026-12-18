---
title: "Using it with ProPresenter"
description: "Bring a ChurchScreens screen into ProPresenter as a live video input."
---

# Using it with ProPresenter

If your announcement screens are driven by ProPresenter, the player's NDI output slots in as a live video input. Your slides keep running on their own schedule, and ProPresenter decides *where* they appear.

The same steps work for other NDI receivers such as vMix or OBS; only the menu names differ.

## Set it up

::: steps
1. **Run the player** on a Mac on the same network as the ProPresenter Mac, with **NDI** switched on. Check that the popover shows the NDI source name, `CHURCHSCREENS (Lobby)`.
2. **Add the input in ProPresenter.** Open **Video Inputs**, choose **NDI**, and select `CHURCHSCREENS (Lobby)`.
3. **Put it on a look.** Add that input to the look used by the announcements screen, as a full-screen or background layer.
4. **Check the popover.** **Receivers** should change from *No receivers connected* to *1 receiver connected*.
:::

ProPresenter's own audio, such as your pre-service music, is unchanged. If you want a video slide's sound in ProPresenter too, switch on **Send audio** for the screen in the admin.

## Good habits

* **Name each screen clearly** in the admin ("Lobby", "Fellowship Hall"). The name becomes the NDI source name, so it is also what you pick in ProPresenter.
* **Keep a fallback.** Put a fixed slide in ProPresenter underneath the NDI input, so a missing input shows something rather than a black screen. The server also emails admins if a screen stops checking in during a scheduled block.
* **Match the resolution.** Set the screen to the size ProPresenter's output uses (usually **1920 × 1080**) under the screen's settings.
* **Use a wired connection.** NDI is happiest over Ethernet. Wi-Fi can drop frames at 1080p.
* **Test on a weekday.** Use **Identify** on each screen to confirm the right source is on the right look.

## Troubleshooting

If the source does not appear in ProPresenter, both Macs may be on different subnets or VLANs, or the player may not have **Local Network** permission. See [Troubleshooting](/mac-player/troubleshooting).
