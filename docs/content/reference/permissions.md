---
title: "Roles and permissions"
description: "What each role can do."
---

# Roles and permissions

Every person in a church has one role. Roles are cumulative: each one can do everything the roles below it can.

**Viewer < Editor < Admin < Owner**

| | Viewer | Editor | Admin | Owner |
|---|:-:|:-:|:-:|:-:|
| **See** the dashboard, slides, media, playlists, schedules, screens and previews | ✓ | ✓ | ✓ | ✓ |
| **Create and edit** slides | | ✓ | ✓ | ✓ |
| **Design** a slide in the browser | | ✓ | ✓ | ✓ |
| **Upload** media, add web pages and streams, rename and tag media | | ✓ | ✓ | ✓ |
| **Submit** a slide or edit **for approval** | | ✓ | ✓ | ✓ |
| **Pause** or **resume** a slide | | ✓ | ✓ | ✓ |
| **Archive** a slide | | own slides | any | any |
| **Publish** a slide, **approve** or **reject** submissions | | | ✓ | ✓ |
| **Restore** an archived slide, **delete** a draft or archived slide | | | ✓ | ✓ |
| **Bulk** extend, tag or end slides | | | ✓ | ✓ |
| **Delete** or re-process media | | | ✓ | ✓ |
| Create and edit **playlists** | | | ✓ | ✓ |
| Create and edit **schedules** | | | ✓ | ✓ |
| **Pair, edit, command** (identify, reload, restart, unpair) and **delete** screens, manage groups | | | ✓ | ✓ |
| Change **church settings** and **locations** | | | ✓ | ✓ |
| **Invite**, change and remove **members** (other than owners) | | | ✓ | ✓ |
| Create and revoke **API tokens** | | | ✓ | ✓ |
| Read the **audit log** and **device logs** | | | ✓ | ✓ |
| Invite, change or remove another **owner** | | | | ✓ |

## Notes

* **Editors suggest, admins decide.** An editor's new slide, or change to a live slide, is held until an admin approves it. See [Review and approval](/using/approvals).
* **Taking something down is always safe.** Pause, resume and archive of your own slide never need approval.
* **A church always has an owner.** The last owner cannot be demoted or removed.
* **Tokens are limited by their creator.** An API token can never have a higher role than the person who created it.
* **Everyone can see the preview.** Viewers can open a screen's preview to see what is on, which is why it is safe to give a deacon or a volunteer coordinator the viewer role.

## Choosing a role

| Person | Suggested role |
|---|---|
| Pastor, office administrator, communications lead | Admin |
| The one or two people who run the system | Owner |
| Ministry leaders and volunteers who add announcements | Editor |
| Someone who only needs to see what is showing | Viewer |
| An integration (a script, a Zapier flow) | A token with the lowest role that works |
