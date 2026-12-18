# ChurchScreens TV player

Android TV / Google TV client for ChurchScreens. Kotlin, Jetpack Compose, Media3 (ExoPlayer), OkHttp.
It uses the same device API, pairing flow and manifest as the Mac player (`/device/v1`).

```bash
export JAVA_HOME=<JDK 21> ANDROID_HOME=$HOME/Library/Android/sdk
./gradlew testDebugUnitTest assembleDebug
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

Layout: `core/` (API client, manifest models, timeline engine, asset cache, sync engine; no UI),
`ui/` (setup, pairing, status panel, player). User docs are in `docs-site/content/android-tv`.
Release signing is optional and read from `ANDROID_KEYSTORE_FILE`, `ANDROID_KEYSTORE_PASSWORD`,
`ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`.
