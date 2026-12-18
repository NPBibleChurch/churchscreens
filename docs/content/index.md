---
title: "ChurchScreens"
description: "Open-source digital signage for churches: announcement slides, schedules and approvals for lobby and hallway screens."
---

# ChurchScreens

ChurchScreens puts your announcements on the screens in your lobby, hallway and fellowship hall, and keeps them current without anyone walking around with a USB stick.

You upload a graphic or a video, say when it should run, and the right screens show it at the right time. Someone on the welcome team can submit a slide from their phone, and a pastor or office admin approves it before it goes live.

![The ChurchScreens dashboard](/assets/img/dashboard.png)

## What you can do

::: grid
::: card "Announce" icon:megaphone
Upload images and videos, or [design a slide](/using/slide-designer) right in the browser. Give each one a run window: "until the event date", "Sundays only", "before and after services".
:::

::: card "Schedule" icon:calendar-clock
Build [playlists](/using/playlists), then say which one plays on which screen and when. A one-time schedule for Christmas Eve beats the weekly schedule, then steps aside.
:::

::: card "Review" icon:badge-check
Editors submit slides. Admins [approve or send them back](/using/approvals) with a note. Changes to a live slide wait for approval while the old version keeps playing.
:::

::: card "Show" icon:monitor-play
Use whatever you have. The [Android TV player](/android-tv/install) plays straight to a TV from a Google TV or Android TV box. The [browser player](/browser-player/setup) turns any device with a web browser (a Raspberry Pi, mini PC or Chromebox) into a screen with nothing to install. The [Mac player](/mac-player/install) adds an NDI video source for ProPresenter, vMix or OBS, as well as a full-screen output.
:::
:::

## Where to start

::: callout info "Brand new?"
Read [Quick start](/getting-started/quick-start). It takes you from nothing to a slide playing on a screen, in about 30 minutes.
:::

| If you are... | Read |
|---|---|
| **A volunteer or staff member** who adds announcements | [Slides](/using/slides), [Design a slide](/using/slide-designer), [Review and approval](/using/approvals) |
| **An admin** who runs the screens | [How it fits together](/getting-started/concepts), [Playlists](/using/playlists), [Schedule](/using/schedule), [Screens](/using/screens) |
| **The tech person** who sets it up | [Install with Docker](/self-hosting/docker), [Configuration](/self-hosting/configuration), [Mac player](/mac-player/install) |
| **A developer** | [REST API](/reference/api), [Run from source](/contributing/development) |

## Good to know

* **It is built for churches.** There is no classroom, kids-check-in or room-booking feature. Announcements, schedules and approvals, done well.
* **You host it.** One container image and a MongoDB database. Your church's content stays on your server. A hosted multi-church mode exists for people who run it for others; see [Multi-tenant mode](/self-hosting/multi-tenant).
* **Screens keep playing offline.** The player caches everything it needs, so a network drop on a Sunday morning does not blank the lobby.
* **It works on your phone.** The admin is built to be used from a phone, so staff can pull an announcement down from the parking lot.
* **Light and dark.** Every screen has both themes; pick one under [Your account](/using/account).

ChurchScreens is open source under the MIT license. The code is at [github.com/NPBibleChurch/churchscreens](https://github.com/NPBibleChurch/churchscreens).
