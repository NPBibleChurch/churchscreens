---
title: "Planning Center"
description: "Optional. Start a slide from a Planning Center Calendar event, and keep a This week at church slide up to date."
---

# Planning Center

If your church keeps its events in Planning Center Calendar, ChurchScreens can read them so you do not retype them. It is **read-only**: ChurchScreens never creates, edits or deletes anything in Planning Center.

Two things use the connection:

* **From calendar**, in the slide editor. Pick an event and the title, subtitle, tags and run window are filled in. It can import the event's Church Center image as the graphic.
* **[This week at church](/using/calendar-slide)**, a slide that lists what is coming up and redraws itself when the calendar changes.

Connecting is an owner or admin task. Anyone who can edit slides can then use the picker.

## Connect

Open **Settings → Planning Center**. You see one of two screens, depending on how your server is set up.

### Connect with Planning Center (OAuth)

If the server has a Planning Center OAuth app configured, you see **Connect with Planning Center**. Press it, sign in to Planning Center and allow read access to Calendar. You come back to ChurchScreens connected. Tokens refresh automatically. If Planning Center ever stops accepting them, ChurchScreens asks you to connect again.

Server owners set this up with [`PCO_CLIENT_ID` and `PCO_CLIENT_SECRET`](/self-hosting/configuration#planning-center).

### Personal access token

Without an OAuth app, use a token:

1. Go to [api.planningcenteronline.com/personal_access_tokens](https://api.planningcenteronline.com/personal_access_tokens) and create a token.
2. Paste the **Application ID** and **Secret** into ChurchScreens and press **Connect**.

ChurchScreens tests them before saving. They are stored encrypted, only the last four characters of the secret are ever shown, and they are never sent back to the browser. A personal token acts as the person who made it, so use an account that can see the calendar and that will stay with your church. If that person leaves, create a new token and paste it in.

**Disconnect** removes the saved credentials. Calendar slides stop updating and keep their last picture.

## Which events are used

Under **Calendar settings** you choose what ChurchScreens considers. These apply to the picker and to every calendar slide.

| Setting | What it does |
| --- | --- |
| Events to include | Only events published to Church Center (the default), or every approved event. |
| Only events tagged | Keep only events with one of these Planning Center tags. |
| Never show events tagged | Always leave out events with one of these tags. Handy for an "Internal" tag. |
| Hide events whose name contains | Comma-separated words, for example `setup, staff, rehearsal`. |
| “This week at church” slides | On by default. Turn it off to stop people creating calendar slides and to pause updating the existing ones, without disconnecting Planning Center. The **From calendar** picker keeps working. |
| Start showing a slide (days before) | Used by **From calendar**. |
| Stop showing a slide | At the end of the event day, or when the event ends. |

Times are the ones shown on Church Center. Setup and teardown blocks you add in Planning Center are not included. Canceled events and events still waiting for approval in Planning Center are always left out.

## Start a slide from an event

In the slide editor for a new slide, press **From calendar**.

1. Search or scroll the list of upcoming events and select one.
2. Choose whether to **use the event's image as the graphic**, how many days before to start showing it, and when to stop.
3. Press **Use this event**.

The title comes from the event. The run window is set from the event's date: it starts the chosen number of days before, and ends at the end of the day or when the event ends. If you did not import an image, pick or design a graphic next.

Nothing is saved until you press **Save draft**, **Publish** or **Submit for approval**.

### With AI assist

If [AI assist](/using/ai-assist) is on, it polishes the wording. The calendar is treated as the authority on the name, date and place, so the model cannot move your event to a different day. When the event has an image, the model also reads the flyer. Without AI assist, the subtitle is a plain line such as `Thu, Dec 24 · 6:00 PM · Sanctuary` and you add tags yourself.

## Troubleshooting

| You see | What to do |
| --- | --- |
| "Planning Center rejected the credentials" | The token was revoked or mistyped. Create a new one and paste it in again. |
| The picker is empty | Check the filters under **Calendar settings**. By default only events published to Church Center appear. |
| An event is missing | It may be canceled, unapproved, or have no future dates. |
| Changes in Planning Center take a few minutes | Events are cached for five minutes. Use **Check now** on a calendar slide to refresh immediately. |
