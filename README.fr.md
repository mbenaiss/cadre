# Wallframe

[English](README.md)

Un tableau de bord mural pour [Home Assistant](https://www.home-assistant.io), pensé pour une vieille tablette ou un
cadre photo Android.

![L'écran Aujourd'hui : heure, météo, agenda, températures, lumières et prochains métros](docs/media/today.png)

| | | |
| --- | --- | --- |
| ![Pièces, électricité, ce qui est allumé](docs/media/maison.png) | ![Agenda de la famille](docs/media/agenda.png) | ![Photos choisies dans iCloud](docs/media/photos.png) |

- **Trouve ta maison tout seul.** Pièces, lumières, agendas, météo, capteurs et enceintes sont lus dans Home Assistant.
  Ce que tu n'as pas n'est pas affiché.
- **Prévient.** Une fuite d'eau ou de la fumée occupe tout l'écran ; une porte restée ouverte affiche un bandeau.
- **Montre tes photos.** Les albums choisis dans iCloud, privés ou partagés, deviennent le diaporama. Les originaux
  restent dans iCloud.
- **Tourne sur du vieux matériel.** Android 6 suffit, une fois son moteur web (Android System WebView) en version 106.
  Le serveur consomme peu de mémoire et fonctionne sur un Raspberry Pi.
- **Reste à la maison.** Ni compte ni mesure d'audience. Le jeton de Home Assistant ne quitte jamais le serveur.

Tout est en français et en anglais : la langue se choisit sur l'écran.

## Installer

Il faut une machine qui reste allumée (Linux, Raspberry Pi avec un système 64 bits, ou Mac) avec
[Docker](https://docs.docker.com/get-docker/), et Home Assistant sur le même réseau.

**1. Le serveur**

```sh
curl -fsSL https://raw.githubusercontent.com/mbenaiss/wallframe/main/install.sh | bash
```

Il ne pose aucune question et se termine par une adresse et un code à six chiffres.

**2. L'écran**

Sur la tablette, installe `wallframe.apk` depuis la [dernière
version](https://github.com/mbenaiss/wallframe/releases/latest), ouvre-la, puis tape l'adresse et le code. Un navigateur
récent convient aussi, même celui d'un téléphone.

**3. La maison**

L'écran trouve Home Assistant sur ton réseau : connecte-toi avec ton compte, et le tableau de bord apparaît.

| | |
| --- | --- |
| ![L'écran a trouvé Home Assistant et propose de se connecter](docs/media/setup.fr.png) | ![Maison, langue et services dans les réglages](docs/media/services.fr.png) |

Tout le reste est dans les **Réglages** de l'écran : langue, photos iCloud, prochains métros en Île-de-France, équipe de
football, Proxmox, machines à surveiller, colis, assistant. Sur le serveur, `wallframe` a [cinq commandes
courtes](cli/README.md#français) ; la tablette est décrite dans [android/README.fr.md](android/README.fr.md).

<details>
<summary>Sans l'installateur</summary>

```sh
mkdir -p wallframe/data && cd wallframe
curl -fsSLO https://raw.githubusercontent.com/mbenaiss/wallframe/main/compose.yml
curl -fsSL https://raw.githubusercontent.com/mbenaiss/wallframe/main/.env.example -o .env && chmod 600 .env
docker compose up -d && docker compose logs   # affiche le code
```

</details>

## L'adapter

Rien n'est obligatoire. Pour renommer une pièce ou choisir ce qui s'affiche, écris `data/config.json` : voir
[docs/configuration.fr.md](docs/configuration.fr.md).

## Comment ça marche

| Dossier | Ce que c'est |
| --- | --- |
| `dashboard/` | la page affichée sur l'écran, en JavaScript simple |
| `server/` | sert la page, lit la maison, relaie Home Assistant |
| `icloud/` | copie les albums choisis, à la taille de l'écran |
| `cli/`, `install.sh` | la commande `wallframe` et l'installateur |
| `android/` | l'application plein écran |

Un seul conteneur fait tout tourner. Un écran associé ne peut faire que ce que fait le tableau de bord (lumières,
scènes, musique, listes...) : le serveur refuse toute autre demande à Home Assistant. Détails dans
[SECURITY.md](SECURITY.md).

La partie iCloud passe par l'interface web privée d'icloud.com, qu'Apple ne documente pas et ne garantit pas pour cet
usage : elle peut cesser de fonctionner à tout moment. Apple demande de se reconnecter tous les deux mois environ.

## Développement

[CONTRIBUTING.md](CONTRIBUTING.md) explique comment lancer et tester chaque partie (en anglais). Tout est écrit pour
[Bun](https://bun.sh) ; l'application Android demande un JDK.

## Licence

[MIT](LICENSE). La base de l'application Android et une partie des icônes viennent de
[wesbos/photo-frame-dashboard](https://github.com/wesbos/photo-frame-dashboard), le protocole iCloud de
[pyicloud](https://github.com/picklepete/pyicloud) : voir [THIRD_PARTY.md](THIRD_PARTY.md).

Wallframe n'est affilié ni à Apple, ni à Google, ni à Home Assistant, ni à aucune des marques auxquelles il se connecte.
