---
title: "How the schedule is decided"
description: "The exact rules that decide what a screen plays at any moment."
---

# How the schedule is decided

This page is the precise version of [Schedule](/using/schedule) and [Playlists](/using/playlists), for when you need to know *exactly* why a screen shows what it shows.

## The pipeline

For every screen, the server works out a **timeline**: a list of stretches of time, each with the exact slides to loop. It does this for the next two weeks, using your church's time zone, and sends it to the player. The player simply plays the timeline. It makes no decisions of its own.

The timeline is rebuilt whenever something that affects it changes (a slide is approved, paused or edited, a playlist or schedule is changed, a screen's settings change) and again each night so it keeps looking two weeks ahead. The player is told straight away, and checks about once a minute as a safety net.

## 1. Which playlist?

At any moment, the server looks for a playlist from these sources, **most specific first**:

| # | Source | Set in |
|---|---|---|
| 1 | A **one-time schedule** that targets this screen | **Schedule → Add one-time** |
| 2 | A **one-time schedule** that targets one of the screen's groups | same |
| 3 | A **weekly block** that targets this screen | **Schedule → Add block** |
| 4 | A **weekly block** that targets one of the screen's groups | same |
| 5 | The screen's **default playlist** | **Screens → the screen** |
| 6 | The church's **default playlist** | **Settings → General**, or **Playlists → Org default** |
| 7 | Nothing: **black** | |

Within the same level, if two blocks overlap, the one with the higher priority wins, then the one that started later. (The admin creates blocks at normal priority, so in practice: the more recently started block.)

### Falls through, not blank

A source only counts if its playlist has **something playable at that moment**. If a one-time schedule points at a playlist whose slides are all outside their run windows, paused or unpublished, the screen does not go black: it falls through to the next source on the list.

## 2. Which slides, in what order?

A playlist is turned into a loop like this:

1. Go through its items in order.
2. A **slide** item is included if it is **published**, **not paused** and **inside its run window** at that moment. Otherwise it is skipped.
3. A **tag rule** item adds every slide with that tag that passes the same test, sorted **alphabetically by title**.
4. A slide that appears more than once is kept only at its first position.
5. If the playlist is set to **Shuffle**, the result is shuffled with a fixed seed made from the playlist and the day, so the order is stable for the day and the same on every screen.

Each entry plays for the slide's **Seconds on screen**, or the church's default if it has none. A video plays its full length.

## 3. When does the loop change?

The timeline is split at every moment the answer can change:

* a block starts or ends;
* a slide's run window opens or closes (its start, end, a day boundary, or a time-of-day range);
* a one-time schedule starts or ends.

Neighbouring stretches that would play exactly the same loop are merged, so a boundary that changes nothing does not restart the loop on screen.

### Loops are anchored

A loop is anchored to the start of its stretch of time, not to when a player happened to start. Every screen on the same schedule is therefore **at the same place in the loop**, even if one Mac was restarted midway. A screen that comes back mid-loop jumps to the right slide.

## Run windows

A slide's window passes at a moment when **all** of these are true:

* now is at or after **Starts** (if set) and before **Ends** (if set);
* today is one of the chosen **Days** (or none are chosen, meaning every day);
* the time of day falls inside one of the **Times of day** ranges (or none are set, meaning all day).

All of it is evaluated in the church's time zone.

## Time zones and daylight saving

Everything is calculated in the church's time zone (or a location's, if it has one). A weekly block at 9:00 AM is 9:00 AM on the wall clock all year: on the day clocks change, it stays at 9:00 AM local, and the player sees the correct UTC time. Players only ever receive absolute times, so a Mac with the wrong time zone setting still plays on time.

## Overnight blocks

If a weekly block's **Ends** is earlier than its **Starts**, it runs past midnight into the next day. A Friday 10 PM to 2 AM block ends at 2 AM on Saturday.

## Check any moment

Don't compute this by hand. Use **Screens → Preview what it shows** and pick the date and time: it asks the server the same question the player does, and the **On screen** panel's **Chosen by** line tells you which rule won. A playlist's **What plays when** card shows the playlist's own answer.

## Livestream takeover

A schedule block may carry a livestream. The block then plays the stream (the player shows the live video whenever the stream is on air, otherwise it falls back to the playlist). This is set through the [REST API](/reference/api) (`streamAssetId` on a block) and has no control in the admin yet.
