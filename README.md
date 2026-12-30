# Wallframe

[Français](README.fr.md)

A wall dashboard for [Home Assistant](https://www.home-assistant.io), made for an old tablet or an Android photo frame.

![The Today screen: time, weather, agenda, temperatures, lights and next trains](docs/media/today.png)

| | | |
| --- | --- | --- |
| ![Rooms, electricity, what is on](docs/media/maison.png) | ![Family calendar](docs/media/agenda.png) | ![Photos chosen in iCloud](docs/media/photos.png) |

- **Finds your home by itself.** Rooms, lights, calendars, weather, sensors and speakers are read from Home Assistant.
  What you do not have is not shown.
- **Warns you.** A water leak or smoke fills the screen; a door left open shows a banner.
- **Shows your photos.** Albums chosen in iCloud, private or shared, become the slideshow. Originals stay in iCloud.
- **Runs on old hardware.** Android 6 is enough, once its web engine (Android System WebView) is at version 106. The
  server uses little memory and works on a Raspberry Pi.
- **Stays at home.** No account and no telemetry. The Home Assistant token never leaves the server.

Everything is in English and in French: the language is chosen on the screen.

## Install

You need a machine that stays on (Linux, a Raspberry Pi with a 64-bit system, or a Mac) with
[Docker](https://docs.docker.com/get-docker/), and Home Assistant on the same network.

**1. The server**

```sh
curl -fsSL https://raw.githubusercontent.com/mbenaiss/wallframe/main/install.sh | bash
```

It asks nothing, and ends with an address and a 6-digit code.

**2. The screen**

On the tablet, install `wallframe.apk` from the [latest release](https://github.com/mbenaiss/wallframe/releases/latest),
open it, then type the address and the code. Any recent browser works too, a phone included.

**3. The home**

The screen finds Home Assistant on your network: sign in with your account, and the dashboard appears.

| | |
| --- | --- |
| ![The screen found Home Assistant and offers to sign in](docs/media/setup.png) | ![Home, language and services in the settings](docs/media/services.png) |

Everything else is in **Settings** on the screen: language, iCloud photos, next trains in Ile-de-France, football team,
Proxmox, machines to watch, parcels, assistant. On the server, `wallframe` has [five short commands](cli/README.md); the
tablet is covered in [android/README.md](android/README.md).

<details>
<summary>Without the installer</summary>

```sh
mkdir -p wallframe/data && cd wallframe
curl -fsSLO https://raw.githubusercontent.com/mbenaiss/wallframe/main/compose.yml
curl -fsSL https://raw.githubusercontent.com/mbenaiss/wallframe/main/.env.example -o .env && chmod 600 .env
docker compose up -d && docker compose logs   # shows the code
```

</details>

## Make it yours

Nothing is required. To rename a room or choose what is shown, write `data/config.json`: see
[docs/configuration.md](docs/configuration.md).

## How it works

| Folder | What it is |
| --- | --- |
| `dashboard/` | the page shown on the screen, plain JavaScript |
| `server/` | serves the page, reads the home, relays Home Assistant |
| `icloud/` | copies the chosen albums, at the size of the screen |
| `cli/`, `install.sh` | the `wallframe` command and the installer |
| `android/` | the full-screen app |

One container runs everything. A paired screen can only do what the dashboard does (lights, scenes, music, lists...):
the server refuses any other request to Home Assistant. More in [SECURITY.md](SECURITY.md).

The iCloud part talks to the private web interface of icloud.com, which Apple neither documents nor supports for this
use: it may stop working at any time. Apple asks for a new sign-in about every two months.

## Development

[CONTRIBUTING.md](CONTRIBUTING.md) explains how to run and test each part. Everything is written for
[Bun](https://bun.sh); the Android app needs a JDK.

## License

[MIT](LICENSE). The Android shell and part of the icons come from
[wesbos/photo-frame-dashboard](https://github.com/wesbos/photo-frame-dashboard), the iCloud protocol from
[pyicloud](https://github.com/picklepete/pyicloud): see [THIRD_PARTY.md](THIRD_PARTY.md).

Wallframe is not affiliated with Apple, Google, Home Assistant or any other brand it can connect to.
