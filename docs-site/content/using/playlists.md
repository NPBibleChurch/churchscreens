---
title: "Playlists"
description: "Build the loops your screens play."
---

# Playlists

A playlist is an ordered loop of slides. Screens do not play slides directly; they play whichever playlist the [schedule](/using/schedule) chooses.

![The playlists page](/assets/img/playlists.png)

## Create a playlist

Choose **New playlist**, name it, and choose **Create a playlist**. Good starting points:

* **Welcome loop**: general announcements for any time.
* **Pre-service loop**: what to show in the minutes before the service starts.
* **Kids / youth loop**: a loop for a screen in a particular room.

## Fill it

Open a playlist from the list on the left. Under **Slides**:

* **Add a slide...** picks a specific slide.
* **Add a tag rule...** adds every live slide that carries a tag. See below.

Drag the handle on the left of a row to reorder it, or use the up and down arrows. The trash icon removes it from the playlist; the slide itself is not touched. Choose **Save changes** when you are done.

A playlist plays only slides that are **published**, **not paused** and **inside their run window** at that moment. A slide that is waiting for approval, expired or paused is skipped, and the playlist closes up around the gap. You never have to remove an old slide by hand.

### Tag rules

A tag rule is the easy way to keep a playlist current. Add the rule "lobby", and every live slide tagged `lobby` plays in it. When someone publishes a new `lobby` slide, it joins the loop on its own. When it expires, it drops out.

Slides added by a tag rule play **alphabetically by title** at the position of the rule. If you need a particular order, add those slides individually. A slide that is matched twice (by hand and by a rule, or by two rules) plays once, at its first position.

Use a few simple tags (`lobby`, `kids`, `youth`, `all-campuses`) rather than many specific ones. A slide can have several tags.

## Order

**In order** plays slides top to bottom. **Shuffle** mixes them up so a long loop does not feel repetitive. The mix is the same on every screen for the whole day, so screens that share a playlist stay in step, and it changes the next day.

## Org default

Switch on **Org default** to make a playlist the church's fallback. It plays between scheduled blocks on any screen that has no default playlist of its own. A playlist set this way shows a **Default** badge in the list. The same setting is **Default playlist** under **Settings → General**.

## See what plays when

**What plays when** at the bottom of a playlist shows what it would play at any moment:

* **Check a time** takes a date and time.
* **Time travel (next 14 days)** is a slider over the next two weeks.
* **Now** snaps back to the present.

You see the slides in order, how long each shows, and the **Loop length**. If nothing qualifies at that time, it says **Nothing would play at this time from this playlist.** Use it to check that a Christmas slide really does appear on December 24 and not before.

## Delete a playlist

Admins can **Delete** a playlist. Screens or schedules that used it fall back to the next choice in [the precedence order](/getting-started/concepts#how-it-fits-together-schedules-decide-which-playlist). The slides are not affected.
