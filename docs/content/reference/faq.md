---
title: "FAQ"
description: "Quick answers to common questions."
---

# FAQ

## General

**What is ChurchScreens?**
Open-source digital signage for churches. People submit slides, an admin approves them, and screens in the building play them on a schedule.

**Is it free?**
Yes. It is MIT-licensed and you host it yourself. You pay only for what you run it on (a server, optionally storage and email).

**Do I need to host it myself?**
Yes, there is no hosted service. The [Docker install](/self-hosting/docker) takes about ten minutes, and [Heroku](/self-hosting/heroku) is an option if you would rather not run a server.

**How many screens can I run?**
As many as you have players for, one per screen. A small server comfortably serves dozens. See [Scaling](/self-hosting/scaling).

**Can I use it for more than one church or campus?**
For campuses of one church, use **locations** and **screen groups** ([People and settings](/using/people)). For separate organizations on one server, see [Multi-tenant mode](/self-hosting/multi-tenant).

## Screens and players

**What do I need on the screen end?**
Any one of these, connected to a TV or projector:

* A computer, Raspberry Pi or smart TV with a web browser, using the [browser player](/browser-player/setup).
* An Android TV or Google TV box, using the [Android TV player](/android-tv/install).
* A Mac (macOS 13+), using the [Mac player](/mac-player/install). It can also feed ProPresenter, vMix or OBS over NDI.

**Does it work with ProPresenter?**
Yes, over NDI. See [Using it with ProPresenter](/mac-player/propresenter).

**Can one player drive two screens?**
One player drives one screen. Use a device for each screen, or send one Mac player's NDI source to several displays.

**What if the internet or server goes down?**
Players keep their files on disk and carry on with the last schedule they received. See [Works offline](/mac-player/install#install-and-pair-works-offline).

**Does it play sound?**
Videos can, when **Send audio** is on for the screen. On the Android TV and browser players the sound comes out of the device (browsers may need one click on the page first; see [Set up a browser screen](/browser-player/setup)). The Mac player includes it in its NDI output, and its full-screen display output is silent.

**Can it show a live stream?**
Yes. Add the stream's HLS address under **Media → Add → Livestream** and use it in a slide. See [Media](/using/media).

## Content

**What files can I upload?**
JPG, PNG, WebP, GIF, Photoshop (.psd), MP4, MOV and WebM. See [How uploads are processed](/reference/media-processing).

**My image is huge. Is that a problem?**
No. A playback copy is made (up to 3840 px) and your original is kept. Screens only download the playback copy.

**Can I design a slide in the browser?**
Yes. See [Slide designer](/using/slide-designer).

**Why isn't my slide showing?**
See [A slide does not play](/reference/troubleshooting#troubleshooting-a-slide-does-not-play).

**Can a slide run automatically only on certain dates?**
Yes, with a **run window** (dates, days of the week and times of day). See [Slides](/using/slides).

**How do I get rid of old slides automatically?**
Slides **auto-archive** after a set number of days past their end (14 by default; change it under **Settings → General**).

## People

**Can a volunteer add a slide without it going live?**
Yes: that is what the **Editor** role is for. Their slides wait for an admin. See [Review and approval](/using/approvals).

**Can I log in without a password?**
Yes, use **Email me a sign-in link**, if email is set up.

**Can I use Google or Microsoft sign-in (SSO)?**
Not at the moment.

## Running it

**How do I update it?**
`git pull && docker compose up -d --build`. See [Backups and upgrades](/self-hosting/backups#backups-and-upgrades-upgrade).

**How do I back it up?**
Back up MongoDB and the media. See [Backups and upgrades](/self-hosting/backups).

**Where is my data?**
On your server: the database in MongoDB and the files in the data volume or your S3 bucket. Nothing is sent anywhere else. See [Security and privacy](/reference/security).

**Can I automate it?**
Yes, with the [REST API](/reference/api).

**Can I contribute?**
Please do. See [Development setup](/contributing/development).
