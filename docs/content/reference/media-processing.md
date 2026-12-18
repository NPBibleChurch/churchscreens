---
title: "How uploads are processed"
description: "What ChurchScreens does to images, videos, Photoshop files and web pages."
---

# How uploads are processed

Every upload is processed **once**, by the worker. Your **original is kept untouched**, and one standard **playback** copy is made for screens to download. Screens then fit or crop that copy to their own output size, so you never need to prepare a version per screen.

Files that cannot be read are refused at upload with a clear message and never reach a screen.

## Images

| Step | What happens |
|---|---|
| **Orientation** | The photo's rotation flag is applied, so a phone photo is the right way up. |
| **Color** | Converted to standard sRGB, so colors look the same on every screen. |
| **Metadata** | Camera and location data is removed from the playback copy. The original keeps it. |
| **Size** | The long edge is capped at **3840 px** (`IMAGE_MAX_EDGE`). Smaller images are never enlarged. |
| **Format** | **JPEG**, quality 82 (`IMAGE_JPEG_QUALITY`), efficiently compressed. If the image has **real transparency** it is saved as a compact PNG instead. An image whose transparency channel is fully opaque counts as opaque. |
| **HD copy** | Anything larger than 1920 × 1080 also gets a **1920 × 1080 HD** copy, for screens that cannot use the bigger one. |
| **Thumbnail** | A 960-pixel-wide preview for the admin. |

So a 40 MB camera photo becomes a playback file of a few hundred kilobytes, plus an HD copy, while your original stays available to download from **Media**.

Accepted types: JPG, PNG, WebP, GIF and Photoshop (below). The file's real type is detected from its contents, not from its name or the type your browser claims. **SVG is refused**, because it can carry scripts.

### Photoshop (.psd)

1. If the file contains Photoshop's own **flattened preview** (saved when **Maximize Compatibility** is on), that is used. It is exactly what Photoshop shows.
2. If not, the layers are **combined by ChurchScreens**: visible layers, opacity, blend modes (multiply, screen, overlay and the other standard ones), layer masks, clipping, and groups.
3. Layer **effects** such as drop shadows, strokes and gradient overlays are *not* reproduced. If a design relies on them, save with **Maximize Compatibility**, or export a PNG or JPG.

The original `.psd` is kept and downloadable. Documents over 100 megapixels, files with more than 400 layers, and the large-document `.psb` format are refused with a message telling you to export a smaller file. After that the picture goes through the same steps as any image.

## Videos

| Step | What happens |
|---|---|
| **Inspect** | The format, size, frame rate and audio are read. |
| **Convert** | H.264 (High profile), with the picture the same size as the source, up to 1080p (up to 2160p for 4K sources). HDR video is converted to standard colors so it does not look washed out. |
| **Frame rate** | Normalized to **30 or 60** frames per second. |
| **Quality** | Constant quality, with a bitrate cap (about 12 Mbit/s for HD, 35 for 4K) so a screen can always keep up. |
| **Audio** | Kept, as stereo AAC, so screens with audio turned on can play it. |
| **Streaming** | Set up to start playing before it has fully downloaded. |
| **Poster** | A still frame is saved as the thumbnail. |

A video that is **already** a compatible H.264 MP4 within those limits is not re-encoded; it is just repackaged, which is fast and loses nothing. Accepted types: MP4, MOV, WebM.

## Small servers, interruptions and retries

Converting video is the heaviest job ChurchScreens does. It never loads a video into the app's memory: the file is streamed to disk, converted by ffmpeg, and streamed to storage. What takes memory is ffmpeg itself, and by default it uses a lot on a many-core machine.

**Memory.** ChurchScreens reads the memory limit of the container it runs in (or `PROCESSING_MEMORY_MB`) and picks ffmpeg settings to fit:

| Memory | Settings | Peak ffmpeg memory (4K source to 1080p) |
|---|---|---|
| Under 768 MB (for example a 512 MB Heroku dyno) | One thread, `veryfast` preset, no look-ahead | about 200 MB |
| Under 3 GB | Two encoder threads, `veryfast` preset, short look-ahead | about 290 MB |
| 3 GB or more | ffmpeg defaults, `medium` preset | not limited |

On the smaller settings, a 4K video that needs converting is made at 1080p. A 4K video that is already compatible is only repackaged, so it keeps its 4K version. Files come out slightly larger than with the default preset. Conversion is slower on a small server, roughly real time or a little slower for a single thread.

**Interruptions.** The worker reports in every 15 seconds while it converts. If it stops (the server restarted, was deployed, or ran out of memory), the item is picked up again within about two minutes and the conversion starts over. If ffmpeg is killed, or stops responding for three minutes, the attempt is retried. The second try uses lighter settings and the third the lightest. After three attempts, the item shows **Failed** with an explanation, and an admin can press **Reprocess** after fixing the cause (usually a shorter or smaller video). A file that is simply not a valid video fails right away without retrying.

## Web pages

A web page slide is a picture, not a live page. The worker opens the page in a headless browser at 1920 × 1080, takes a screenshot, and stores it as a **snapshot**. It repeats on the **Refresh snapshot** interval you chose. Every capture has its own checksum, so players download only when it actually changes. Web pages need the browser component; see [Deploy to Heroku](/self-hosting/heroku#deploy-to-heroku-web-page-snapshots) for the one place it is left out, and [Security](/reference/security) for what addresses are blocked.

## Livestreams

Nothing is converted. ChurchScreens stores the stream's HLS address, and the player plays it when it is on air.

## Renditions you can download

Open an item in **Media** and look under **Files**:

| File | What it is |
|---|---|
| **Original upload** | Exactly what you uploaded. |
| **Playback** | The screen-ready copy. |
| **HD** | The 1920 × 1080 copy, for images larger than that. |
| **Thumbnail** | The small preview. |

## If processing fails

The item shows **Failed**, with the reason. Common ones: a corrupt file, an unsupported codec, a Photoshop file that is too big or has no preview and unreadable layers, a video the converter cannot decode. An admin can choose **Try again** (useful after a temporary problem such as a full disk), or you can upload a fresh export.
