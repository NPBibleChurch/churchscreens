---
title: "Review and approval"
description: "How editors submit slides and admins approve them."
---

# Review and approval

ChurchScreens separates **making** announcements from **publishing** them, so a volunteer can add a slide without anything reaching the lobby until someone in charge has seen it.

```text
draft ──(editor submits)──► waiting for approval ──(admin approves)──► live
                                      │
                                      └──(admin sends it back with a note)──► draft
```

## If you are an editor

You can create and edit slides, but you cannot publish them.

::: steps
1. **Create the slide** and set its run window, as in [Slides](/using/slides). Choose **Save draft** to keep working on it later.
2. **Choose Submit for approval** when it is ready. The slide moves to **Waiting for approval** and admins are emailed.
3. **Wait for the decision.** You get an email when it is approved, or when it is sent back, with the admin's note.
4. **If it was sent back**, the slide returns to your drafts with the admin's note. Fix what was asked and submit it again.
:::

### Changing a slide that is already live

Edits to a live slide do not go live until approved, and the **live version keeps playing** the whole time.

::: steps
1. Open the live slide, make your change and choose **Save changes**. It is saved as a *pending edit*. The slide shows an **Edit pending** badge and a note, **Your edit isn't submitted yet**. Nobody else is asked to review it.
2. When you are happy, choose **Submit for approval**. Now it appears in the admins' queue as an edit to a live slide.
:::

If your edit is approved, it replaces the live version. If it is sent back, your pending edit is discarded and the live slide is untouched; the admin's note stays on the slide so you can see what to change.

You can always take your own slides down. Pause and archive need no approval. See [Slides](/using/slides#slides-pause-archive-and-restore).

## If you are an admin or owner

Your own edits publish immediately. Other people's work arrives in two places:

* **Dashboard → Waiting for your approval**
* **Slides → Pending** (the number on the **Slides** menu item shows how many)

Choose **Review** to open it.

![The review screen](/assets/img/slide-review.png)

The review screen shows:

* The slide as it will appear on screen.
* **Details (proposed)**: the run window, days, times, duration and which playlists it would join. For an edit to a live slide, a **What changed** panel shows only the differences.
* **Your decision**: a **Note to** the person who submitted it.

Then:

* **Approve & publish** makes it live right away.
* **Reject** sends it back. A note is required, so the editor knows what to fix.

If you would rather fix it yourself than send it back, choose **Edit this slide** at the bottom of the page.

::: callout info "Everything is recorded"
Submit, approve and reject are all written to the [audit log](/using/people#people-and-roles-audit-log), with who did it and when.
:::

## Email notifications

| When | Who is emailed |
|---|---|
| A slide or edit is submitted | Admins |
| A slide is approved | The person who submitted it |
| A slide is sent back | The person who submitted it, with your note |

Emails only go out if the server has [email configured](/self-hosting/email). Otherwise approvals work exactly the same, but nobody is notified, so check **Slides → Pending** regularly.

## Who can approve

Owners and admins. See [Roles and permissions](/reference/permissions).
