# Configuration

The server reads your home from Home Assistant every five minutes. `data/config.json` corrects or completes what it found:
every setting is optional, and a file with one line is enough.

```json
{ "football": { "name": "Real Madrid", "teamId": "86" } }
```

- An object is merged with what was found, key by key.
- A list replaces the one that was found: copy the current one with `cadre config --json`, then edit it.
- `null` hides a block: `"vacuum": null`.
- The file is read again when it changes, without a restart, and the screens follow within two minutes. A mistake keeps the
  previous settings in use; `cadre config` says where it is.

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

## Optional features

`cadre features` asks for what each one needs and writes it here, or in `.env` for a key: `metro`, `football`, `proxmox`,
`homelab`, `parcels`, `assistant`. `features` turns one off without losing its settings: `"features": { "metro": false }`.
