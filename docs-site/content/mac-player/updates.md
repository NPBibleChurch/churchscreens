---
title: "Updates"
description: "How the player updates itself, and how to publish updates from your own server."
---

# Updates

The player checks your server for a newer version every few hours. When one is available, the popover shows **Version x is available** with an **Update** button. Choose it and the player downloads the update, installs it and restarts.

## Updates are signed

The player will only install an update whose **signature** it can verify against a public key that is built into the app. A compromised or misconfigured server cannot push code to your Macs, because it cannot produce a valid signature. If the signature is wrong, the install is refused.

## Where updates come from

Your server offers updates from a small file, `releases.json`, in its data directory. There is none by default, so the player simply reports that it is up to date. Most churches update by downloading a new `.dmg` from the [releases page](https://github.com/NPBibleChurch/churchscreens/releases) and replacing the app. The signed self-update is for people running a fleet of Macs.

### Publish an update (advanced)

::: steps
1. **Create a signing key, once.** Keep the private key safe and secret.

   ```bash
   node tools/sign-release.mjs keygen release-key.pem
   ```

   It prints the **public key**. Build the player with it as `UPDATE_PUBLIC_KEY`; see [Build the Mac player](/contributing/mac-build).

2. **Build the new version and sign it.**

   ```bash
   node tools/sign-release.mjs sign release-key.pem \
     clients/mac/dist/ChurchScreensPlayer-1.1.0.zip 1.1.0 \
     https://screens.example.org/downloads/ChurchScreensPlayer-1.1.0.zip "What changed"
   ```

   It prints a block of JSON.

3. **Save that JSON** as `releases.json` in the server's data folder: the parent of `STORAGE_PATH`, which is `/data` in Docker.

4. **Host the zip** at the address you gave in the command.
:::

Players pick up the new version on their next check.

## Updating the server

The server and the player are updated separately. Server upgrades are in [Backups and upgrades](/self-hosting/backups#backups-and-upgrades-upgrade).
