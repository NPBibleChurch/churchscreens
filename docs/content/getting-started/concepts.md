---
title: "How it fits together"
description: "Slides, playlists, schedules and screens: what each one is and how they combine."
---

# How it fits together

Four things matter. Once you know how they connect, everything else in the admin makes sense.

| Thing | What it is | Where you manage it |
|---|---|---|
| **Slide** | One announcement: a graphic or video, plus when it may run. | **Slides**, **Media** |
| **Playlist** | An ordered loop of slides. | **Playlists** |
| **Schedule** | Which playlist plays on which screen, and when. | **Schedule** |
| **Screen** | A TV or projector driven by a player: a Mac, an Android TV box, or a web browser. | **Screens** |

```text
 Slide  ──►  Playlist  ──►  Schedule  ──►  Screen
 (what)      (the loop)     (when)         (where)
```

## Slides decide what may play

A slide has a **run window**: when it may play. You can set a start and end date, the days of the week, and times of day. "Christmas Eve Services" can run from December 1 to 8 PM on December 24. "Men's Breakfast" can run on Fridays only. A slide outside its window is skipped everywhere, automatically.

A slide also has a **status**: draft, waiting for approval, live, paused or archived. Only live slides play. See [Slides](/using/slides) and [Review and approval](/using/approvals).

## Playlists decide the order

A playlist is a loop. You add slides one by one, or add a **tag rule** such as "every live slide tagged `lobby`". A tag rule means a new slide shows up in the right playlists as soon as it is live, with no editing.

## Schedules decide which playlist

Each screen can have:

* a **default playlist**, which plays whenever nothing more specific applies;
* **weekly blocks**, such as "Monday to Friday, 8 AM to 5 PM: Weekday loop";
* **one-time schedules** for special events, such as "Christmas Eve, 3 PM to 8 PM".

When more than one applies, the most specific wins:

1. A one-time schedule for **this screen**
2. A one-time schedule for **the screen's group**
3. A weekly block for **this screen**
4. A weekly block for **the group**
5. The screen's **default playlist**
6. The church's **default playlist** (**Settings → General**)
7. Black, if none of the above exists

If the playlist that wins has nothing playable right then, the screen falls through to the next one on the list.

You can group screens (for example "Lobby displays") and schedule the group once instead of each screen. See [Schedule](/using/schedule) and, for the exact rules, [How the schedule is decided](/reference/scheduling).

## Screens play it

The Mac player downloads a **timeline** from the server: the next two weeks of what to play, already worked out with your church's time zone and daylight saving taken into account. It stores the files on its own disk and plays from there. If the network drops, it keeps playing. When something changes in the admin (a slide is approved, a schedule is edited), the server tells the player straight away.

::: callout tip "The mental model"
You never "send" anything to a screen. You publish slides and set schedules. Screens work out for themselves what to show.
:::

## Who can do what

There are four roles: **owner**, **admin**, **editor** and **viewer**. The short version: editors suggest, admins decide. See [People and roles](/using/people) and the full [permissions table](/reference/permissions).
