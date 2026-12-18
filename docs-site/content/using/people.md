---
title: "People and roles"
description: "Invite your team, choose roles, and see who changed what."
---

# People and roles

ChurchScreens has four roles. Choose the least access that lets someone do their job.

| Role | Can do |
|---|---|
| **Owner** | Everything, including adding and removing other owners. |
| **Admin** | Everything except managing owners: approve slides, run playlists, schedules and screens, manage people, settings and tokens. |
| **Editor** | Create and edit slides and upload media, then **submit for approval**. Cannot publish. |
| **Viewer** | Look, but not change anything. |

The full list is in [Roles and permissions](/reference/permissions).

::: callout tip "Who should get what"
Give **volunteers and ministry leaders** the **editor** role: they can add their announcements, and you keep the final say. Give **office staff and pastors** **admin**. Keep **owner** for one or two people who run the system.
:::

## Invite someone

::: steps
1. Go to **Settings → Members** and choose **Invite someone**.
2. Enter their **Email** and choose a **Role**.
3. Choose **Send invitation**.
:::

![The members page](/assets/img/settings-members.png)

They get an email with a link that works for seven days. They choose a name and password, and they are in. If the person already has a ChurchScreens account, the link adds your church to it.

If the server has no [email](/self-hosting/email) set up, ChurchScreens shows you the invitation link instead, under **Invitation created**. Copy it and send it yourself.

![Inviting a person](/assets/img/settings-invite.png)

Pending invitations are listed on the same page, and you can cancel one before it is used.

## Change a role or remove someone

On **Settings → Members**, change a person's role from the drop-down beside their name, or use the trash icon to remove them. They lose access immediately. The slides they created stay.

Rules that protect you from locking yourself out:

* A church must always have **at least one owner**.
* Only an owner can invite, change or remove another owner.
* You cannot change your own role, and on a self-hosted server you cannot remove yourself. Ask another owner.

## Locations

**Settings → Locations** lists the places you run screens: "Main building", "North campus". Add one with **New location**. A screen can then be assigned to a location from its settings.

![Locations](/assets/img/settings-locations.png)

## API tokens

**Settings → API tokens** creates keys that let other tools talk to ChurchScreens. See [REST API](/reference/api).

![API tokens](/assets/img/settings-tokens.png)

Choose a **Token name**, a role, and create it. The token is shown once, so copy it straight away. A token can never have more access than the person who creates it. Delete a token to revoke it at once.

## Storage

**Settings → Storage** shows how much space your library uses (**Used**), split **By kind**, and a **Library** count.

![Storage](/assets/img/settings-storage.png)

## Audit log

**Settings → Audit log** is a record of changes: who did what, and when. It covers slide submissions, approvals, rejections, edits and archives, screen pairing and deletion, token creation and revocation, member changes, and a screen going offline. Times are shown in your church's time zone.

![The audit log](/assets/img/settings-audit.png)

Use it to answer "who changed the Christmas slide?" and "when did the lobby screen go offline?".

## Church settings

**Settings → General** holds the church-wide options.

![General settings](/assets/img/settings-general.png)

| Setting | What it does |
|---|---|
| **Church name** | Shown in the sidebar and in emails. |
| **Time zone** | Used by every schedule and run window. |
| **Default seconds per slide** | How long an image shows if the slide does not say. Default 10. |
| **Auto-archive after (days)** | Expired slides are archived this long after they end. Default 14. `0` leaves them in place. |
| **Max upload (MB)** | The largest file anyone may upload. Default 4096. |
| **Default playlist** | The fallback for screens with none of their own. |

Only owners and admins can change these.
