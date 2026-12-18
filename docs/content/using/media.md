---
title: "Media library"
description: "Upload images and videos, add web pages and livestreams, and download any version of a file."
---

# Media library

**Media** holds every graphic, video, web page and stream your slides use. A slide points at one item in the library, and one item can be used by many slides.

![The media library](/assets/img/media.png)

## Upload files

Choose **Upload**, or drag files anywhere onto the **Media** page. Several at once is fine, and big videos upload in the background in resumable chunks, so a dropped Wi-Fi connection does not start them over.

| You can upload | Notes |
|---|---|
| **Images** | JPG, PNG, WebP, GIF. Photoshop `.psd` files also work: see below. |
| **Videos** | MP4, MOV, WebM. |

Anything else is refused with a clear message, and the file never reaches a screen. SVG files are not accepted. The default size limit is 4096 MB per file; an admin can change it under **Settings → General → Max upload (MB)**.

Each upload is processed once: the original is kept untouched, and a playback copy is made for screens to download. A badge shows progress, and the item becomes usable when it reaches 100%. For exactly what happens, see [How uploads are processed](/reference/media-processing).

::: callout tip "Big files are fine"
Uploading a 40 MB photo from a camera is fine. ChurchScreens makes a screen-sized copy for playback (at most 3840 pixels on the long edge) and keeps your original, so screens download a small file while you keep the full-size one.
:::

### Photoshop files

Upload a `.psd` and it plays like any image. ChurchScreens uses the flattened preview that Photoshop saves with the file. If the file was saved without one (Photoshop's **Maximize Compatibility** turned off), it combines the layers itself. That works well for photos, text and simple layers but does not reproduce layer effects such as gradient overlays or drop shadows. If a Photoshop file looks wrong, turn on **Maximize Compatibility** when saving it, or export a PNG or JPG. Your original `.psd` is kept and can be downloaded. Only `.psd` is supported; large-document `.psb` files are not.

## Add a web page or a livestream

Choose **Add web page or stream**.

| Type | Use it for |
|---|---|
| **Web page (snapshot)** | Showing a web page, such as a weather page or a donation tracker. ChurchScreens takes a picture of the page on a schedule and plays the picture. |
| **Livestream (HLS)** | A live video address ending in `.m3u8`. It is stored as a link, not downloaded, and the player shows the live video when it is on air. |

For a web page, **Refresh snapshot** sets how often the picture is retaken: **Every minute**, **Every 5 minutes**, **Every 15 minutes** or **Every hour**. Every capture is saved as a new version, and screens pick it up automatically.

::: callout warning "Web pages need the browser component"
Web page snapshots use a headless browser inside the worker. The standard Docker image includes it. The slim Heroku image leaves it out to stay small; see [Deploy to Heroku](/self-hosting/heroku#deploy-to-heroku-web-page-snapshots). Pages on private networks (`localhost`, `192.168.x.x`, and so on) are blocked on purpose, so the feature cannot be used to reach internal services.
:::

## Open an item

Select a thumbnail to see its details:

![A media item](/assets/img/media-asset.png)

* **Type**, **Size**, **Stored** (the size on disk) and the **Original** file name.
* **Used by**: how many slides use it.
* **Files**: every version ChurchScreens holds, each with a **Download** link.
* **Name** and **Tags**: rename it and add comma-separated tags.

### Download any version

Under **Files** you can download:

* **Original upload**: exactly what you uploaded, byte for byte.
* **Playback**: the screen-ready copy.
* **HD** (when present): a 1920 × 1080 copy made for large images.
* **Thumbnail**: the small preview.

Use **Original upload** when you need the file back.

### When processing fails

An item that could not be processed shows a **Failed** badge and a **Processing failed** message that says why. Admins can choose **Try again**. A corrupt or unsupported file will fail again; upload a fresh copy instead.

## Delete an item

Admins can **Delete** an item. If a slide uses it, you are told how many and must remove it from those slides first. A deletion cannot be undone.

## Storage

**Settings → Storage** shows how much space the library uses, split by images and videos. See [Storage](/self-hosting/storage) for where files live and how to move them.
