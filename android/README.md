# Wallframe for Android

[Français](README.fr.md)

A small kiosk app that shows your Wallframe dashboard on a wall tablet or a photo frame running Android 6 or later.
One APK for everyone: the server address is typed on the device, nothing has to be rebuilt.

## Install

1. Start the Wallframe server and note its address.
2. Copy `wallframe.apk` to the device (download it in its browser, or use a USB stick or an SD card) and open it.
   Android asks you to allow installing from this source. With a cable, `adb install -r wallframe.apk` works too.
3. Open Wallframe, type the server address (for example `192.168.1.10:8787`) and tap **Continue**.
   `http://` and port `8787` are added when missing. An `https://` address without a port uses 443.
4. Type the 6-digit code shown at the end of the installation, or by `wallframe pair` on the server.

The app follows the language of the device, English or French.

The microphone permission is requested the first time voice search is used.

The page needs version 106 or later of the web engine and says so when it is older: update "Android System WebView" in
the Play Store. On Android 6, 106 is the last version. Android 6 and 7.0 may also reject recent
HTTPS certificates: use `http://` on your local network.

## Make it the home app

In Android settings, open Apps, then Default apps, then Home app, and choose Wallframe (the menu names vary). Wallframe
then starts with the device. Hold two fingers still on the screen for 1.5 seconds to get back to Android settings.

## Change server

- The page can open the address screen with `window.WallframeKiosk.openSetup()`.
- When the server cannot be reached, a **Change the server address** button appears after a few attempts.
- If another web page answers at the old address, clear the app storage in Android settings and open Wallframe again.

## Build

Needs JDK 17, Android build-tools 34 and platform 34. No Gradle, no library.

```sh
./test.sh                    # address parsing and origin checks
./build.sh                   # build/wallframe.apk, signed with the Android debug key
VERSION=1.2.0 KEYSTORE=release.jks KEYSTORE_ALIAS=wallframe KEYSTORE_PASSWORD_FILE=pass.txt ./build.sh
```

Keep the release keystore safe: Android only installs an update signed with the same key as the installed app.

## Page bridge

The dashboard finds `window.WallframeKiosk` inside the app: `openSetup()`, `appVersion()`, `startListening()`,
`stopListening()`, `isListening()`, `micLevel()`, `volume()`, `maxVolume()`, `setVolume(v)`, `lux()`,
`setBrightness(level)`.

## Credits

The kiosk shell is adapted from [wesbos/photo-frame-dashboard](https://github.com/wesbos/photo-frame-dashboard)
(MIT License, Copyright (c) 2026 Wes Bos). See [LICENSE-photo-frame-dashboard.txt](LICENSE-photo-frame-dashboard.txt).
