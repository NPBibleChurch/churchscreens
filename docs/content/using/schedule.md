---
title: "Schedule"
description: "Decide which playlist plays on which screen, and when."
---

# Schedule

The schedule says which [playlist](/using/playlists) a screen plays at which time. Open it from **Schedule** in the sidebar, then pick a screen at the top right.

![The schedule](/assets/img/schedule.png)

The grid shows the week for the chosen screen, one coloured box for each stretch of time and the playlist that plays in it. Use the arrows beside the date to move week to week. Below the grid are the lists you edit: **Weekly blocks**, **One-time schedules** and **Between blocks**.

## Weekly blocks

A weekly block repeats every week: "Monday to Friday, 8 AM to 5 PM: Weekday loop". Typical examples:

| Block | Days | Time | Playlist |
|---|---|---|---|
| Weekday | Mon–Fri | 8:00 AM – 5:00 PM | Weekday loop |
| Sunday pre-service | Sun | 8:30 AM – 9:25 AM | Pre-service loop |
| Men's breakfast | Sat | 7:00 AM – 10:00 AM | Men's Breakfast loop |

::: steps
1. Choose **Add block**.
2. Under **Applies to**, choose a single screen or a [group](/using/screens#screens-groups) of screens.
3. Choose the **Playlist**, tick the days, and set **Starts** and **Ends** times. An end earlier than the start runs past midnight.
4. Save. The grid updates, and screens receive the change within seconds.
:::

Edit or delete a block with the pencil icon next to it.

## One-time schedules

For a special event, add a one-time schedule instead of changing the weekly one. It overrides every weekly block while it is running, then steps aside and the normal schedule resumes by itself. There is nothing to put back afterwards.

::: steps
1. Choose **Add one-time**.
2. Give it a **Name** such as "Christmas Eve".
3. Choose **Applies to**, the **Playlist**, and the **Starts** and **Ends** date and time.
4. Save.
:::

Each one shows a status: **Upcoming**, **This week**, **Running** or **Ended**.

Use these for Christmas Eve, a funeral, VBS week, a conference, or a Sunday with a special order of service.

## Between blocks

Where no block applies, the screen plays its **default playlist**, then the church's **Org default** playlist, and if neither exists, **shows black**. The **Between blocks** card tells you which one a screen will use. Set a screen's default under [Screens](/using/screens#screens-settings), and the church default under [Playlists](/using/playlists#playlists-org-default).

## Which one wins?

When several things apply at the same moment, the most specific wins:

1. One-time schedule on the screen
2. One-time schedule on the screen's group
3. Weekly block on the screen
4. Weekly block on the group
5. The screen's default playlist
6. The church's default playlist

If the playlist that wins has **nothing playable at that moment** (every slide in it is outside its run window, paused or unpublished), the screen falls through to the next choice on the list rather than showing a blank. Full detail is in [How the schedule is decided](/reference/scheduling).

## Time zones

Everything on this page is in your church's time zone (**Settings → General → Time zone**), including daylight saving changes. A 9 AM block is 9 AM on the wall clock all year. A location can carry its own time zone, for a campus in a different zone; that is set through the [REST API](/reference/api) and applies to the screens in that location.

## Check your work

Do not wait for Sunday. Open a screen and choose **Preview what it shows**: it lets you jump to "Sunday 9:45 AM" or any other moment and see exactly what the screen will show. See [Screens](/using/screens#screens-preview-what-a-screen-shows).

::: callout info "Livestream takeover (API only)"
A schedule block can also carry a livestream and tell the screen "play this stream if it is live, otherwise the playlist". This is available through the [REST API](/reference/api) (`streamAssetId` on a block); the admin screens do not have a control for it yet.
:::
