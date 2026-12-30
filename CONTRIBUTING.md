# Contributing

Bug reports, fixes and ideas are welcome. Open an issue first for anything larger than a small fix.

[Bun](https://bun.sh) 1.4.2 or newer runs everything. The Android app needs JDK 17 and the Android build-tools 34, and
`make lint` needs shellcheck.

```sh
make            # lint, build and test everything
make test       # the tests only
make image      # the Docker image, as wallframe:dev
make apk        # android/build/wallframe.apk, signed with your debug key
```

To work on the dashboard with your own home:

```sh
cd dashboard && bun install && bun run build
cd ../server && HA_URL=http://192.0.2.10:8123 HA_TOKEN="$(cat ~/token)" DATA_DIR=/tmp/wallframe bun run src/index.ts
```

- Add or update the tests of what you change. Use data that could be real (a client "Julie Martin", a calendar
  "Famille"), never yours.
- Comments explain a reason that the code does not show, not what the code does.
- One topic per pull request.
- A new request to Home Assistant has to be added to `server/src/ha-allow.ts`.
- The page must keep working on Android 6: test on an old WebView before using a recent CSS or JavaScript feature.
