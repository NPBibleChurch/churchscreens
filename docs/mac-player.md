# ChurchScreens Player for Mac

A menu-bar app that plays a screen's schedule and sends the picture to one or both of these outputs:

* **NDI**: a video source named `CHURCHSCREENS (<screen name>)` that any NDI receiver (ProPresenter, vMix, OBS, a hardware decoder) can pick up. On by default.
* **Full-screen display**: a borderless window that fills a connected display (an HDMI or DisplayPort TV, a projector). Off by default; turn it on in the popover and choose the display, or leave it on Automatic to use the first display that isn't the one with your menu bar.

Both can run at the same time. Audio is off by default; turn it on per screen in the admin UI to send slide-video audio over NDI as 48 kHz stereo (the full-screen display is silent).

## Install

1. For the NDI output, install the free **NDI Tools** from [ndi.video](https://ndi.video/tools/) (the player loads NDI's runtime from there; it can't ship it). The full-screen display output doesn't need it.
2. Open `ChurchScreensPlayer-<version>.dmg`, drag the app to Applications, launch it. First launch of an unsigned build: right-click → Open.
3. Click the menu-bar icon, enter your server address, and click Connect. The popover (and every enabled output) shows a pairing code.
4. In the admin UI: **Screens → Pair a screen**, enter the code, name the screen.

The player keeps a SHA-256-verified cache in `~/Library/Application Support/ChurchScreens`, so it keeps playing through network loss and restarts. Tick **Launch at login** in the popover.

## Using NDI with ProPresenter

1. Add the NDI source as a live video input in ProPresenter (Video Inputs → NDI → `CHURCHSCREENS (Lobby)`).
2. Put that input on the announcements screen's look. ProPresenter's own audio (the Spotify pre-service music) is unchanged.
3. Consider a fallback announcement slide in ProPresenter for a missing input. The server alerts when a screen's heartbeat stops during a scheduled block.

## Troubleshooting

* **Full-screen display is on but nothing shows**: the chosen display isn't connected (the popover says so). Plug it in, or pick **Automatic**. The window follows displays being connected and disconnected.
* **The window covers the Dock or my menu bar**: on the display that has the menu bar the window sits below it, so the menu stays reachable. For signage, a dedicated second display is the cleaner setup.

* **"NDI not available"**: NDI Tools isn't installed, or isn't in `/usr/local/lib`, `/Library/NDI SDK for Apple`, or an NDI app's `Frameworks` folder. Set `CHURCHSCREENS_NDI_LIB=/path/to/libndi.dylib` to point at it.
* **Source not visible from another Mac**: allow the app on the local network (System Settings → Privacy → Local Network) and make sure both Macs are on the same subnet/VLAN. NDI uses mDNS.
* **Menu → Log…** shows recent activity, which is also uploaded to the server (Screens → the screen → Device log).
* **Identify** (popover, or from the admin UI) draws the screen's name over the output for 8 seconds.

## Build from source

Needs Xcode command-line tools (Swift 5.9+), macOS 13+.

```bash
cd clients/mac
swift test                                   # timeline, cache, compositor, video decode, update signatures
swift run ChurchScreensPlayer                # run unbundled
VERSION=1.0.0 scripts/build-app.sh --dmg     # universal .app, .zip (for updates) and .dmg in dist/
```

Signing and notarizing:

```bash
CODESIGN_IDENTITY="Developer ID Application: Your Church (TEAMID)" \
NOTARY_PROFILE=churchscreens-notary \
UPDATE_PUBLIC_KEY=<base64 public key> \
VERSION=1.0.0 scripts/build-app.sh --dmg
```

(`xcrun notarytool store-credentials churchscreens-notary` creates the keychain profile once.) Without an identity the app is ad-hoc signed. To bundle NDI's runtime into the app when your licence allows it, pass `NDI_LIB=/path/to/libndi.dylib`.

Handy debugging switches: `--snapshot out.png --delay 5` renders the current output frame to a PNG; `CS_VERBOSE=1` mirrors the log to stderr; `CS_DATA_DIR`, `CS_SUITE`, `CS_SERVER`, `CS_TOKEN` run a throwaway instance. `tools/ndi_probe.py` receives the NDI source (frames and audio peak) the way a receiver does.

## Self-update

The app checks `GET /device/v1/agent/latest?platform=macos` every few hours and offers the update in its popover. An update installs only if its Ed25519 signature over the archive's SHA-256 verifies against the public key compiled into the app, so a compromised server can't push code to your Macs.

```bash
node tools/sign-release.mjs keygen release-key.pem          # once; prints the public key for UPDATE_PUBLIC_KEY. Keep the .pem private.
node tools/sign-release.mjs sign release-key.pem clients/mac/dist/ChurchScreensPlayer-1.1.0.zip 1.1.0 https://screens.example.org/downloads/ChurchScreensPlayer-1.1.0.zip "Fixes"
```

Save the printed JSON as `<data dir>/agent/releases.json` on the server (the data dir is the parent of `STORAGE_PATH`, `/data` in Docker) and host the zip at the URL you gave.
