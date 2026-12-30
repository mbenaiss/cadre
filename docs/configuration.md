# Configuration

[Français](configuration.fr.md)

Home Assistant, the language and the optional features are set on the screen, in **Settings**. This file is for the
rest.

The server reads your home from Home Assistant every five minutes. `data/config.json` corrects or completes what it
found: every setting is optional, and a file with one line is enough.

```json
{ "rooms": [{ "name": "Living room", "areas": ["living_room"] }], "vacuum": null }
```

- An object is merged with what was found, key by key.
- A list replaces the one that was found: copy the current one from `data/state/discovered.json`, then edit it.
- `null` hides a block: `"vacuum": null`.
- The file is read again when it changes, without a restart, and the screens follow within two minutes. A mistake keeps
  the previous settings in use; `wallframe logs` says where it is.

[config.example.json](../config.example.json) shows every setting with realistic values.

## Found in Home Assistant

| Setting | What it is |
| --- | --- |
| `rooms` | rooms with their temperature, humidity, CO2, fine particles and light; `bedroom` for the evening card, `short` for a shorter name |
| `calendars` | calendars and their colors |
| `weather` | the weather entity, and when they exist: next rain, alert, UV, clouds, air quality, pollen |
| `lights`, `allLights` | lights of the main screen, and the group that holds them all |
| `scenes` | buttons of the main screen; `moments` says when each one shows: `morning`, `day`, `evening`, `tomorrow`, as a list or with a rank |
| `doors`, `leaks`, `smoke` | contacts and alarms; the first door is the front door |
| `presence` | sensors that wake the screen up |
| `vacuum`, `todo`, `music`, `voice` | vacuum cleaner, reminders and shopping list, speakers, speech recognition when there is one |

## To write yourself

| Setting | What it is |
| --- | --- |
| `modes` | `input_boolean` or `switch` entities shown as buttons, for example an away mode |
| `energy` | sensors of the electricity meter |
| `purifier` | a fan or air purifier with its options |
| `airing` | a text sensor that says which room to air |
| `health` | what the "to check" list leaves out: `ignore` and `mute` are regular expressions, `lowBattery` a percentage |
| `weather.chips` | values added to the weather card: `{ "label": "Pool", "entity": "sensor.pool_temperature", "when": "binary_sensor.pool_open" }`; without `when`, always shown |
| `music.playlists`, `music.playlistScript` | playlists, and the script that starts them |
| `servers.servicesUrl` | a page shown in the Servers tab |

## What the screen sets

What is written in `config.json` or in `.env` wins over the screen, which then shows it with a lock: `language` (`en` or
`fr`), `metro`, `football`, `proxmox`, `homelab`, `parcels`, `assistant`, and `HA_URL`, `HA_TOKEN`, `IDFM_PRIM_KEY`,
`PVE_TOKEN` in `.env`. What the screen saves is in `data/state/settings.json`, readable by the server only.
