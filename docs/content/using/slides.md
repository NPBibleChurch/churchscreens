---
title: "Slides"
description: "Create, schedule, pause and retire announcements."
---

# Slides

A slide is one announcement: a graphic or a video, plus the rules for when it may play.

![The slides library](/assets/img/slides.png)

## Find your way around

The **Slides** page has five tabs:

| Tab | Shows |
|---|---|
| **All** | Everything that is not archived plus archived, with counts. |
| **Live** | Published slides that can play. |
| **Pending** | Waiting for an admin's approval. |
| **Drafts** | Started but not submitted or published. |
| **Archived** | Retired slides. Nothing here plays. |

Use **Search** to find a slide by title or tag, and click a tag chip under the tabs to filter. Switch between **Grid** and **Calendar** to see announcements as cards or laid out on a month calendar by when they run.

## Create a slide

::: steps
1. **Choose New slide** (top right of **Slides**, or on the **Dashboard**).

2. **Pick the graphic.** Upload a new file, or choose one already in your [media library](/using/media). You can also choose [Design a slide](/using/slide-designer) to make one in the browser. If your church has turned on [AI assist](/using/ai-assist), the details below are suggested for you. If it has connected [Planning Center](/using/planning-center), **From calendar** starts the slide from an event.

3. **Fill in the details.**

   * **Title**: what people on your team call it. Not drawn on the screen.
   * **Subtitle**: a note shown in the library. Not drawn on the screen.
   * **Seconds on screen**: how long an image shows. Leave it on **Playlist default** to use the church's setting (10 seconds unless you changed it). Videos play to the end.
   * **Tags**: labels such as `lobby` or `kids`. Playlists can include every slide with a tag.

4. **Set the run window** (below).

5. **Publish, or submit for approval.** Owners and admins see **Publish**; editors see **Submit for approval**. **Save draft** keeps it unpublished while you work on it.
:::

Anything you write in the title and subtitle is for your team. What appears on the TV is only the graphic or video, so put the words you want people to read *in the graphic*.

## Fill or Fit

Under the graphic, **Fill** and **Fit** decide what happens when the picture's shape differs from the screen's:

* **Fill** scales the picture until it covers the whole screen, cropping the edges if needed. Best for full-bleed photos.
* **Fit** shows the whole picture with nothing cropped, leaving bars if the shapes differ. Best for graphics with text near the edges.

For the cleanest result, make graphics 1920 × 1080 (16:9).

## The run window

The run window says when a slide may play. A slide plays only while it is **published** *and* inside its window.

![The run window](/assets/img/slide-edit.png)

| Setting | What it does |
|---|---|
| **Presets** | One-click starting points: **Always**, **Next 7 days**, **Through this month**, **Sundays only**. |
| **Starts** / **Ends** | The first and last moment it may play. Leave **Ends** empty to run until you take it down. The time zone shown under the field is your church's. |
| **Days** | Limit to certain days of the week. None selected means every day. |
| **Times of day** | Limit to one or more time ranges, such as 8:00 to 10:30 and 12:00 to 2:00. Choose **Add a time range**. None means all day. |

A few examples:

* *Christmas Eve service times*: **Starts** December 1, **Ends** December 24 at 8:00 PM.
* *Men's Breakfast*: **Days** Saturday only, **Times of day** 7:00 AM to 10:00 AM.
* *Sunday-only welcome slide*: preset **Sundays only**.

Once a slide's end date passes it stops playing automatically. After the number of days set in **Settings → General → Auto-archive after (days)** it is archived to keep the library tidy.

## Tags

Add a tag by typing it under **Add a tag** and choosing **Add**. Tags are lowercase and let a [playlist's tag rule](/using/playlists#playlists-fill-it-tag-rules) pick the slide up automatically. A new slide tagged `lobby` joins every playlist with a `lobby` rule the moment it goes live.

## Pause, archive and restore

On a slide's page, under **Actions**:

* **Pause** stops a slide playing without changing anything else. Use it when a plan changes for a week. **Resume** puts it back.
* **Archive** retires a slide. It stops playing everywhere. An admin can **Restore** it, which brings it back as a draft.
* **Delete** (admins) removes a slide for good. It is only offered for drafts and archived slides, so a live slide cannot be deleted by accident: archive it first. The graphic stays in the media library.

Taking something down is always safe, so pause, resume and archive never need approval. Editors can archive slides they created; an admin can archive any slide.

## Change many at once

Tick the box on several slides (or **Select all**) and a bar appears:

* **Extend 1 week** pushes every end date out by seven days (admins).
* **Add tag** adds a tag to all of them (admins).
* **End now** ends their run windows immediately; they stay in the library (admins).
* **Pause** and **Resume**.
* **Archive** (you are asked to confirm).

## Edit a slide that is already live

If you are an **admin or owner**, your edits are saved and live immediately.

If you are an **editor**, your change is saved as a *pending edit*. The live version keeps playing until an admin approves yours. The slide shows an **Edit pending** badge. See [Review and approval](/using/approvals).
