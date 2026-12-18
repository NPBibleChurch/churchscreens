---
title: "Build the Mac player"
description: "Build, sign and release the Swift player."
---

# Build the Mac player

The player is a Swift package in `clients/mac` with a script that makes a normal `.app`, a zip and a disk image.

## Build and test

You need macOS 13+ and Xcode (or its command-line tools).

```bash
cd clients/mac
swift test                                   # unit tests
VERSION=1.2.0 scripts/build-app.sh --dmg     # app, zip and dmg in clients/mac/dist
```

The result is `dist/ChurchScreens Player.app`, `dist/ChurchScreensPlayer-<version>.zip` and (with `--dmg`) `dist/ChurchScreensPlayer-<version>.dmg`.

## Signing and notarization

Without any settings the app is **ad-hoc signed**, which is fine for your own Macs (right-click, Open, the first time). For a copy that opens without a warning on other people's Macs, you need an Apple Developer account:

| Variable | Meaning |
|---|---|
| `CODESIGN_IDENTITY` | Your *Developer ID Application* certificate name |
| `NOTARY_PROFILE` | A `notarytool` keychain profile, to notarize and staple the result |
| `UPDATE_PUBLIC_KEY` | The public key the app trusts for [self-updates](/mac-player/updates) |
| `NDI_LIB` | Path to `libndi.dylib`, to bundle NDI inside the app instead of asking people to install NDI Tools (check NDI's license terms first) |
| `BUILD` | The build number |

```bash
CODESIGN_IDENTITY="Developer ID Application: Your Church (TEAMID)" \
NOTARY_PROFILE=churchscreens-notary \
VERSION=1.2.0 scripts/build-app.sh --dmg
```

## Rolling and tagged releases

Two GitHub Actions workflows publish the app:

* **`mac-latest.yml`** builds on every push to `main` that touches `clients/mac/**` and updates a **rolling pre-release** named `mac-latest` (version `0.0.<run number>`). This is what the [install page](/mac-player/install) links to.
* **`release.yml`** runs for tags like `v1.2.0`. It publishes the Docker image to GitHub Container Registry and attaches a Mac build to a release.

To sign in CI, add the signing values as repository secrets; without them the workflows publish ad-hoc-signed builds.

## How the player is organized

| Part | Does |
|---|---|
| `PlayerCore` | Pairing, sync, caching, the schedule engine, rendering |
| `ChurchScreensPlayer` | The menu-bar app and its views |
| NDI and display outputs | Draw the same frames to NDI and to a full-screen window |

### Debug flags

For development and screenshots the app accepts:

```text
--show-popover --debug-state <running|running-both|running-display|ndi-missing|pairing|setup|offline>
--snapshot out.png --delay 2
CS_VERBOSE=1  CS_DATA_DIR=/tmp/cs  CS_SERVER=http://localhost:8080  CS_TOKEN=csdev_…
```
