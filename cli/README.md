# The `cadre` command

Installs, connects and maintains the server of the wall frame. Everything runs in Docker: nothing else is installed on
the machine.

## Install

```sh
curl -fsSL https://raw.githubusercontent.com/mbenaiss/cadre/main/install.sh | bash
```

On a machine that stays on (Linux or macOS) with Docker and `docker compose`. Without Docker, the installer explains how
to get it; on Debian and Ubuntu it offers to run Docker's official installer, after showing the commands. It never runs
`sudo` without asking.

It then opens `cadre setup`, three steps:

1. **Home Assistant**: its address and a long-lived access token (Home Assistant, your profile, Security). Both are
   checked at once.
2. **Server**: it starts, and shows what it found: rooms, lights, calendars, sensors, music players.
3. **Frame**: the application for the tablet, the address to type and a 6-digit code.

Use the IP address of Home Assistant: a name such as `homeassistant.local` is unknown inside a container. When the
machine can find it, the setup proposes the address. Reserve that address in your router, so that it does not change.

Options, after `bash -s --`:

| Option | Effect |
| --- | --- |
| `--yes` | no question, `sudo` commands included; `cadre setup` is left for later |
| `--dir <path>` | folder of the settings and the data, `~/cadre` by default |
| `--port <n>` | port of the server, 8787 by default |
| `--ref <ref>` | branch, tag or commit the files come from |
| `--image <image>` | another image of the server |
| `--dry-run` | shows what would be done, changes nothing |
| `--uninstall`, `--purge` | see [Uninstall](#uninstall) |

Running the command again updates everything and keeps your settings.

## Commands

| Command | What it does |
| --- | --- |
| `cadre` | a menu of everything below |
| `cadre setup` | the three steps; run again, the present values are the default answers |
| `cadre pair` | a new code to connect a screen, valid 15 minutes |
| `cadre status` | server, address, Home Assistant, what was found, features, screen, iCloud |
| `cadre features` | turns the optional features on and off, asks for what each one needs |
| `cadre config` | checks `data/config.json` and shows the configuration in use |
| `cadre update` | latest image and latest command |
| `cadre restart` | needed after a change of `.env` by hand |
| `cadre logs` | follows the log; `-n 100` prints the last lines only |
| `cadre uninstall` | removes the server, keeps the data |
| `cadre version`, `cadre --help` | |

Texts are in French or in English, from the language of the terminal. `CADRE_LANGUAGE=en` or `fr` decides otherwise.

### Optional features

| Id | What it needs |
| --- | --- |
| `metro` | next trains in Ile-de-France: a free key from [PRIM](https://prim.iledefrance-mobilites.fr), a line and a stop |
| `football` | the name of a team |
| `proxmox` | the addresses of the servers and an API token with the role `PVEAuditor`, which can only read |
| `homelab` | the machines and sites to watch: `NAS=192.0.2.20:5000, Site=https://example.org` |
| `parcels` | a SQLite database of parcels copied into `data/`, or another server that has one |
| `assistant` | an image that contains the `claude` command, or another server that has it |

A feature turned off keeps its settings. The photos of iCloud are connected from the frame itself, in its photo settings.

## Scripts

Without a terminal, with `--json` or with values given as arguments, nothing is asked. The exit code is not 0 after a
failure. With `--json`, the standard output holds only JSON; a failure is `{"error": "...", "fix": "..."}`, `fix` being
there when there is something to do about it.

A secret is never an argument, where every program of the machine could read it: it is given on the standard input.

```sh
curl -fsSL https://raw.githubusercontent.com/mbenaiss/cadre/main/install.sh | bash -s -- --yes
cadre setup --ha-url http://192.0.2.10:8123 --token-stdin < token-file
cadre features on football football.teamId=86 football.name="Real Madrid"
cadre features on metro IDFM_PRIM_KEY=- metro.line=C01371 metro.quay=22097 < key-file
cadre features off metro
cadre features --json        # every feature with the values it takes
cadre pair --json
```

`cadre status --json` (exit code 1 when the server or Home Assistant does not answer):

| Field | Content |
| --- | --- |
| `service.state` | `running`, `stopped` or `absent` |
| `service.answers` | the server answers |
| `service.version`, `service.image` | text, `version` can be null |
| `address` | address for the screens, or null when the machine has no network |
| `homeAssistant` | `url`, `ok`, `version`, and `error`: null, `not_set`, `bad_address`, `local_name`, `this_machine`, `unreachable`, `certificate`, `not_home_assistant` or `wrong_token` |
| `found` | number of `rooms`, `lights`, `calendars`, `sensors`, `players`, `scenes`, `doors`; null when the server does not answer |
| `features` | list of `{"id", "on"}` |
| `frame` | `paired`: true or false, null when the server does not answer; `lastSeen`: its date or null |
| `icloud` | `state` and `syncedAt`, or null when the server does not answer |
| `configProblems` | list of texts about `data/config.json`, empty when it is valid |

`cadre pair --json`: `code`, `validMinutes`, `address`, `apk`.

`cadre config --json`: `file`, `exists`, `problems`, `config` (null when the server does not answer).

## Files

| Path | Content |
| --- | --- |
| `~/cadre/.env` | settings and keys, the Home Assistant token included; readable by you only |
| `~/cadre/compose.yml` | how Docker runs the server; replaced by updates, the previous one stays in `compose.yml.bak` |
| `~/cadre/compose.override.yml` | yours, if you need to change something: Docker reads it too, updates leave it alone |
| `~/cadre/data/config.json` | what you correct or add to what was found in Home Assistant (see `config.example.json`) |
| `~/cadre/data/` | photos, iCloud session, token of the screens |
| `~/.local/bin/cadre` | the command |

`CADRE_HOME` designates another folder. The command itself is a short script that drives Docker; the questions run in a
container of the same image, which sees that folder and has no access to Docker.

## Uninstall

```sh
cadre uninstall            # removes the container, the image and the command, keeps ~/cadre
cadre uninstall --purge    # also deletes the settings and the data, after asking
```

Then delete the token in Home Assistant: your profile, Security. The install command does the same with
`bash -s -- --uninstall`.

## Development

```sh
cd cli && bun test
shellcheck ../install.sh cadre
```

The tests install into a temporary home with a fake `docker`, and reach nothing on the network.
