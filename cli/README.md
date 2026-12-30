# The `wallframe` command

[Français](#français)

It drives Docker and nothing else: every setting is on the screen.

| Command | What it does |
| --- | --- |
| `wallframe` | says whether the server runs, and its address |
| `wallframe pair` | a code to connect a screen, valid 15 minutes |
| `wallframe update` | latest version, settings kept |
| `wallframe restart` | needed after a change of `.env` |
| `wallframe logs` | follows the log |
| `wallframe uninstall` | removes the server, keeps the data; `--purge` deletes it, after asking |

It speaks the language of the terminal; `WALLFRAME_LANGUAGE=en` or `fr` decides otherwise.

The installer takes options after `bash -s --`: `--dir <path>` (`~/wallframe` by default), `--port <n>` (8787), `--yes`,
`--dry-run`, `--ref <ref>`, `--image <image>`. Without Docker, it explains how to get it; on Debian and Ubuntu it offers
to install it, after showing the commands. It never runs `sudo` without asking.

| File | Content |
| --- | --- |
| `~/wallframe/.env` | port, time zone and image; readable by you only |
| `~/wallframe/compose.override.yml` | yours, if you need to change how Docker runs it: updates leave it alone |
| `~/wallframe/data/` | settings, keys, photos, iCloud session: the folder to back up |
| `~/.local/bin/wallframe` | the command |

After an uninstall, delete the token in Home Assistant: your profile, Security.

Tests: `cd cli && bun test`. They install into a temporary home with a fake `docker`, and reach nothing on the network.

## Français

Elle pilote Docker et rien d'autre : tous les réglages sont sur l'écran.

| Commande | Ce qu'elle fait |
| --- | --- |
| `wallframe` | dit si le serveur tourne, et son adresse |
| `wallframe pair` | un code pour connecter un écran, valable 15 minutes |
| `wallframe update` | dernière version, réglages gardés |
| `wallframe restart` | à faire après un changement de `.env` |
| `wallframe logs` | suit le journal |
| `wallframe uninstall` | retire le serveur, garde les données ; `--purge` les supprime, après confirmation |

Elle parle la langue du terminal ; `WALLFRAME_LANGUAGE=en` ou `fr` en décide autrement.

L'installateur accepte des options après `bash -s --` : `--dir <chemin>` (`~/wallframe` par défaut), `--port <n>`
(8787), `--yes`, `--dry-run`, `--ref <ref>`, `--image <image>`. Sans Docker, il explique comment l'obtenir ; sur Debian
et Ubuntu, il propose de l'installer après avoir montré les commandes. Il ne lance jamais `sudo` sans demander.

| Fichier | Contenu |
| --- | --- |
| `~/wallframe/.env` | port, fuseau horaire et image ; lisible par toi seulement |
| `~/wallframe/compose.override.yml` | à toi, pour changer la façon dont Docker le lance : les mises à jour n'y touchent pas |
| `~/wallframe/data/` | réglages, clés, photos, session iCloud : le dossier à sauvegarder |
| `~/.local/bin/wallframe` | la commande |

Après une désinstallation, supprime le jeton dans Home Assistant : ton profil, Sécurité.
