# Wallframe pour Android

[English](README.md)

Une petite application plein écran qui affiche ton tableau de bord Wallframe sur une tablette murale ou un cadre photo
sous Android 6 ou plus récent. La même pour tout le monde : l'adresse du serveur se tape sur l'appareil.

## Installer

1. Démarre le serveur Wallframe et note son adresse.
2. Copie `wallframe.apk` sur l'appareil (télécharge-le dans son navigateur, ou passe par une clé USB ou une carte SD) et
   ouvre-le. Android demande d'autoriser l'installation depuis cette source. Avec un câble, `adb install -r
   wallframe.apk` convient aussi.
3. Ouvre Wallframe, tape l'adresse du serveur (par exemple `192.168.1.10:8787`) et touche **Continuer**. `http://` et le
   port `8787` sont ajoutés s'ils manquent. Une adresse en `https://` sans port utilise le 443.
4. Tape le code à six chiffres affiché à la fin de l'installation, ou par `wallframe pair` sur le serveur.

L'application suit la langue de l'appareil, français ou anglais.

L'autorisation du micro est demandée à la première recherche vocale.

La page demande la version 106 ou plus du moteur web et le dit quand il est plus ancien : mets à jour « Android System
WebView » dans le Play Store. Sur Android 6, la 106 est la dernière version. Android 6 et 7.0 peuvent aussi refuser des
certificats HTTPS récents : utilise `http://` sur ton réseau local.

## En faire l'écran d'accueil

Dans les réglages d'Android, ouvre Applications, puis Applications par défaut, puis Application d'accueil, et choisis
Wallframe (les noms varient). Wallframe démarre alors avec l'appareil. Garde deux doigts immobiles sur l'écran pendant
1,5 seconde pour revenir aux réglages d'Android.

## Changer de serveur

- Quand le serveur est injoignable, un bouton **Changer l'adresse du serveur** apparaît après quelques essais.
- Si une autre page web répond à l'ancienne adresse, vide le stockage de l'application dans les réglages d'Android et
  rouvre Wallframe.

La construction de l'application est décrite dans la [version anglaise](README.md#build).
