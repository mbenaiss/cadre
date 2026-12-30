# Configuration

[English](configuration.md)

Home Assistant, la langue et les fonctions optionnelles se règlent sur l'écran, dans les **Réglages**. Ce fichier sert
au reste.

Le serveur relit ta maison dans Home Assistant toutes les cinq minutes. `data/config.json` corrige ou complète ce qu'il
a trouvé : chaque réglage est facultatif, et un fichier d'une ligne suffit.

```json
{ "rooms": [{ "name": "Salon", "areas": ["salon"] }], "vacuum": null }
```

- Un objet est fusionné avec ce qui a été trouvé, clé par clé.
- Une liste remplace celle qui a été trouvée : copie l'actuelle depuis `data/state/discovered.json`, puis modifie-la.
- `null` cache un bloc : `"vacuum": null`.
- Le fichier est relu dès qu'il change, sans redémarrage, et les écrans suivent en moins de deux minutes. En cas
  d'erreur, les réglages précédents restent en place ; `wallframe logs` dit où elle est.

[config.example.json](../config.example.json) montre chaque réglage avec des valeurs réalistes.

## Trouvé dans Home Assistant

| Réglage | Ce que c'est |
| --- | --- |
| `rooms` | pièces avec température, humidité, CO2, particules fines et lumière ; `bedroom` pour la carte du soir, `short` pour un nom plus court |
| `calendars` | agendas et leurs couleurs |
| `weather` | l'entité météo et, si elles existent : prochaine pluie, vigilance, UV, nuages, qualité de l'air, pollens |
| `lights`, `allLights` | lumières de l'écran principal, et le groupe qui les contient toutes |
| `scenes` | boutons de l'écran principal ; `moments` dit quand chacun s'affiche : `morning`, `day`, `evening`, `tomorrow`, en liste ou avec un rang |
| `doors`, `leaks`, `smoke` | ouvertures et alarmes ; la première porte est la porte d'entrée |
| `presence` | capteurs qui réveillent l'écran |
| `vacuum`, `todo`, `music`, `voice` | aspirateur, rappels et liste de courses, enceintes, reconnaissance vocale s'il y en a une |

## À écrire toi-même

| Réglage | Ce que c'est |
| --- | --- |
| `modes` | entités `input_boolean` ou `switch` affichées en boutons, par exemple un mode absent |
| `energy` | capteurs du compteur électrique |
| `purifier` | un ventilateur ou purificateur d'air avec ses options |
| `airing` | un capteur texte qui dit quelle pièce aérer |
| `health` | ce que la liste « à vérifier » laisse de côté : `ignore` et `mute` sont des expressions régulières, `lowBattery` un pourcentage |
| `weather.chips` | valeurs ajoutées à la carte météo : `{ "label": "Piscine", "entity": "sensor.temperature_piscine", "when": "binary_sensor.piscine_ouverte" }` ; sans `when`, toujours affichée |
| `music.playlists`, `music.playlistScript` | playlists, et le script qui les lance |
| `servers.servicesUrl` | une page affichée dans l'onglet Serveurs |

## Ce que règle l'écran

Ce qui est écrit dans `config.json` ou dans `.env` l'emporte sur l'écran, qui l'affiche alors avec un cadenas :
`language` (`en` ou `fr`), `metro`, `football`, `proxmox`, `homelab`, `parcels`, `assistant`, et dans `.env` : `HA_URL`,
`HA_TOKEN`, `IDFM_PRIM_KEY`, `PVE_TOKEN`. Ce que l'écran enregistre est dans `data/state/settings.json`, lisible par le
serveur seulement.
