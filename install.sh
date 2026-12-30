#!/usr/bin/env bash
# One-line installer of Cadre, a wall frame for Home Assistant (see cli/README.md):
#   curl -fsSL https://raw.githubusercontent.com/mbenaiss/cadre/main/install.sh | bash
#   curl -fsSL https://raw.githubusercontent.com/mbenaiss/cadre/main/install.sh | bash -s -- --help
# It fetches compose.yml and the `cadre` command, then opens `cadre setup`. Written for bash 3.2 (macOS's /bin/bash).

cadre_usage() {
  if [[ "$lang" == fr ]]; then
    cat <<'EOF'
Installe le serveur de Cadre dans Docker, puis ouvre cadre setup pour le relier à Home Assistant.

usage : install.sh [options]        (depuis curl : curl -fsSL <url> | bash -s -- [options])
  --yes, -y        accepte tout sans question, commandes sudo comprises, et n'ouvre pas cadre setup (CADRE_INSTALL_YES=1)
  --dir <chemin>   dossier des réglages et des données (CADRE_HOME, par défaut ~/cadre)
  --ref <ref>      branche, étiquette ou commit d'où viennent les fichiers (CADRE_INSTALL_REF, par défaut main)
  --image <image>  autre image du serveur (CADRE_INSTALL_IMAGE)
  --port <n>       port du serveur (CADRE_INSTALL_PORT, par défaut 8787)
  --dry-run        montre ce qui serait fait et ne change rien
  --uninstall      retire le serveur et la commande cadre, garde les réglages et les données
  --purge          avec --uninstall : supprime aussi les réglages et les données
  -h, --help       cette aide

Relancer la même commande met à jour et garde tes réglages.
EOF
  else
    cat <<'EOF'
Installs the server of Cadre in Docker, then opens cadre setup to connect it to Home Assistant.

usage: install.sh [options]         (from curl: curl -fsSL <url> | bash -s -- [options])
  --yes, -y        accepts everything without a question, sudo commands included, and does not open cadre setup
                   (CADRE_INSTALL_YES=1)
  --dir <path>     folder of the settings and the data (CADRE_HOME, default ~/cadre)
  --ref <ref>      branch, tag or commit the files come from (CADRE_INSTALL_REF, default main)
  --image <image>  another image of the server (CADRE_INSTALL_IMAGE)
  --port <n>       port of the server (CADRE_INSTALL_PORT, default 8787)
  --dry-run        shows what would be done and changes nothing
  --uninstall      removes the server and the cadre command, keeps the settings and the data
  --purge          with --uninstall: also deletes the settings and the data
  -h, --help       this help

Running the same command again updates and keeps your settings.
EOF
  fi
}

cadre_install_main() {
  set -euo pipefail

  local lang="${CADRE_LANGUAGE:-${LC_ALL:-${LC_MESSAGES:-${LANG:-}}}}"
  case "$lang" in [fF][rR]*) lang=fr ;; *) lang=en ;; esac

  tr_() { if [[ "$lang" == fr ]]; then printf '%s' "$2"; else printf '%s' "$1"; fi; }
  say() { printf '%s\n' "$(tr_ "$1" "$2")"; }
  title() { printf '\n==> %s\n' "$(tr_ "$1" "$2")"; }
  die() { printf 'install: %s\n' "$(tr_ "$1" "$2")" >&2; exit 1; }

  local args=("$@")
  local yes="${CADRE_INSTALL_YES:-0}" dir="${CADRE_HOME:-}" bin="$HOME/.local/bin/cadre" ref="${CADRE_INSTALL_REF:-}" image="${CADRE_INSTALL_IMAGE:-}"
  local port="${CADRE_INSTALL_PORT:-}" dry_run=0 uninstall=0 purge=0
  while (($#)); do
    case "$1" in
      --dir | --ref | --image | --port)
        [[ -n "${2:-}" ]] || die "$1 needs a value" "$1 demande une valeur"
        case "$1" in --dir) dir="$2" ;; --ref) ref="$2" ;; --image) image="$2" ;; --port) port="$2" ;; esac
        shift 2 ;;
      -y | --yes) yes=1; shift ;;
      --dry-run) dry_run=1; shift ;;
      --uninstall) uninstall=1; shift ;;
      --purge) purge=1; shift ;;
      -h | --help) cadre_usage; return 0 ;;
      *) printf 'install: %s\n\n' "$(tr_ "unknown option $1" "option inconnue : $1")" >&2; cadre_usage >&2; return 2 ;;
    esac
  done
  [[ -z "$port" ]] || { [[ "$port" =~ ^[1-9][0-9]{0,4}$ ]] && ((port < 65536)); } || die "--port must be a number up to 65535" "--port doit être un nombre jusqu'à 65535"
  [[ -z "$image" || "$image" =~ ^[A-Za-z0-9][A-Za-z0-9._/:@-]*$ ]] || die "--image is not the name of an image" "--image n'est pas un nom d'image"
  [[ -z "$ref" || "$ref" =~ ^[A-Za-z0-9][A-Za-z0-9._/-]*$ ]] || die "--ref is not a branch, a tag or a commit" "--ref n'est ni une branche, ni une étiquette, ni un commit"
  [[ "$purge" == 0 || "$uninstall" == 1 ]] || die "--purge goes with --uninstall" "--purge va avec --uninstall"
  # A new run without --dir goes on with the folder of the first one: the cadre command knows it.
  # shellcheck disable=SC2154
  if [[ -z "$dir" ]] && grep -q '^default_home=' "$bin" 2>/dev/null; then
    dir="$(eval "$(grep '^default_home=' "$bin" | head -n 1)" && printf '%s' "$default_home")"
  fi
  dir="${dir:-$HOME/cadre}"
  [[ "$dir" == /* ]] || dir="$PWD/$dir"
  while [[ "$dir" == */ && "$dir" != / ]]; do dir="${dir%/}"; done
  # Docker reads a colon as the end of the path.
  case "$dir" in / | "$HOME" | *:* | *\"* | *\\* | *$'\n'*) die "$dir cannot be the folder of Cadre: choose another --dir" "$dir ne peut pas être le dossier de Cadre : choisis un autre --dir" ;; esac

  # A fork or a local copy can be used with CADRE_SOURCE_URL. `cadre update` gives it too, so that a ref is kept.
  local source_url="${CADRE_SOURCE_URL:-https://raw.githubusercontent.com/mbenaiss/cadre/main}"
  [[ -z "$ref" ]] || source_url="https://raw.githubusercontent.com/mbenaiss/cadre/$ref"

  # Answers are read from the terminal: when piped from curl, the standard input is the script itself.
  has_tty() { { : <>/dev/tty; } 2>/dev/null; }
  confirm() {
    local answer=""
    [[ "$yes" == 1 ]] && return 0
    has_tty || die "no terminal to ask on: add --yes to accept everything (curl ... | bash -s -- --yes)" "pas de terminal pour demander : ajoute --yes pour tout accepter (curl ... | bash -s -- --yes)"
    printf '    %s ' "$(tr_ "$1 [Y/n]" "$2 [O/n]")" >/dev/tty
    read -r answer </dev/tty || return 1
    case "$answer" in "" | [yYoO]*) return 0 ;; *) return 1 ;; esac
  }

  # Global, not local: the EXIT trap runs after this function has returned.
  CADRE_INSTALL_TMP=""
  trap 'if [[ -n "${CADRE_INSTALL_TMP:-}" ]]; then rm -rf "$CADRE_INSTALL_TMP"; fi' EXIT
  # A page cut short or an error page must not replace a file that works: each one has a line to find in it.
  fetch() {
    curl -fsSL "$source_url/$1" -o "$2" </dev/null || die "cannot download $source_url/$1" "impossible de télécharger $source_url/$1"
    grep -q "$3" "$2" || die "$source_url/$1 is not the expected file" "$source_url/$1 n'est pas le fichier attendu"
  }

  if [[ "$uninstall" == 1 ]]; then
    local un_args=() command_file="$bin"
    [[ "$yes" == 1 ]] && un_args+=(--yes)
    [[ "$dry_run" == 1 ]] && un_args+=(--dry-run)
    [[ "$purge" == 1 ]] && un_args+=(--purge)
    if [[ ! -f "$bin" ]]; then
      # Already uninstalled once, before a --purge.
      CADRE_INSTALL_TMP="$(mktemp -d)"
      command_file="$CADRE_INSTALL_TMP/cadre"
      fetch cli/cadre "$command_file" '^main "\$@"'
    fi
    CADRE_HOME="$dir" CADRE_LANGUAGE="$lang" bash "$command_file" uninstall ${un_args[@]+"${un_args[@]}"} </dev/null
    return 0
  fi

  local os distro="" name os_release="${CADRE_OS_RELEASE:-/etc/os-release}"
  os="$(uname -s)"
  # shellcheck disable=SC1090
  [[ "$os" == Linux && -r "$os_release" ]] && distro="$(. "$os_release" && printf ' %s %s ' "${ID:-}" "${ID_LIKE:-}")"
  name="$(id -un)"

  say "Cadre: a wall frame for Home Assistant. This installs its server on this machine." "Cadre : un cadre mural pour Home Assistant. Ceci installe son serveur sur cette machine."
  [[ "$dry_run" == 1 ]] && say "Dry run: nothing is changed." "Simulation : rien n'est changé."

  # --- Docker --------------------------------------------------------------------------------------------------------
  title "Docker" "Docker"
  local debian=0 docker_state=ready why=""
  [[ "$distro" == *" debian "* || "$distro" == *" ubuntu "* ]] && debian=1
  if ! command -v docker >/dev/null; then
    docker_state=missing
  elif ! why="$(docker info 2>&1 >/dev/null)"; then
    docker_state=stopped
    [[ "$why" == *"permission denied"* ]] && docker_state=forbidden
  elif ! docker compose version >/dev/null 2>&1; then
    docker_state=no_compose
  fi

  explain_docker() {
    if [[ "$os" == Darwin ]]; then
      say "  Install Docker Desktop (https://docs.docker.com/desktop/setup/install/mac-install/) or OrbStack (https://orbstack.dev)," "  Installe Docker Desktop (https://docs.docker.com/desktop/setup/install/mac-install/) ou OrbStack (https://orbstack.dev),"
      say "  open it once, then run this command again." "  ouvre-le une fois, puis relance cette commande."
    elif [[ "$debian" == 1 ]]; then
      say "  The steps for your system: https://docs.docker.com/engine/install/" "  Les étapes pour ton système : https://docs.docker.com/engine/install/"
    else
      say "  Follow https://docs.docker.com/engine/install/ for your system, or install the docker and docker compose packages" "  Suis https://docs.docker.com/engine/install/ pour ton système, ou installe les paquets docker et docker compose"
      say "  of your distribution, then run this command again." "  de ta distribution, puis relance cette commande."
    fi
  }

  local as_root="sudo "
  [[ "$(id -u)" == 0 ]] && as_root=""
  case "$docker_state" in
    ready) say "  docker and docker compose are ready" "  docker et docker compose sont prêts" ;;
    missing)
      say "  Docker is missing. It runs the server, and nothing else is needed." "  Docker manque. C'est lui qui fait tourner le serveur, et rien d'autre n'est nécessaire."
      if [[ "$debian" == 0 || ( -n "$as_root" && -z "$(command -v sudo)" ) ]]; then
        explain_docker
        [[ "$dry_run" == 1 ]] || exit 1
      else
        say "  The official installer of Docker can do it now, with these commands:" "  L'installeur officiel de Docker peut le faire maintenant, avec ces commandes :"
        printf '    curl -fsSL https://get.docker.com -o get-docker.sh\n    %ssh get-docker.sh\n' "$as_root"
        [[ -n "$as_root" ]] && printf '    sudo usermod -aG docker %s\n' "$name" && say "  The last one lets you use docker without sudo, which amounts to administrator rights." "  La dernière te laisse utiliser docker sans sudo, ce qui équivaut à des droits d'administrateur."
        if [[ "$dry_run" == 0 ]]; then
          confirm "Run them?" "Les lancer ?" || { explain_docker; exit 1; }
          CADRE_INSTALL_TMP="$(mktemp -d)"
          curl -fsSL https://get.docker.com -o "$CADRE_INSTALL_TMP/get-docker.sh" </dev/null || die "cannot download https://get.docker.com" "impossible de télécharger https://get.docker.com"
          ${as_root:+sudo} sh "$CADRE_INSTALL_TMP/get-docker.sh" </dev/null || die "the installation of Docker failed (see above)" "l'installation de Docker a échoué (voir ci-dessus)"
          [[ -z "$as_root" ]] || sudo usermod -aG docker "$name"
          docker_state=ready
          docker info >/dev/null 2>&1 || docker_state=forbidden
        fi
      fi
      ;;
    no_compose)
      say "  Docker is here without docker compose (version 2), which is needed." "  Docker est là sans docker compose (version 2), qui est nécessaire."
      if [[ "$debian" == 1 ]]; then
        say "  Install one of these packages: docker-compose-plugin (packages of docker.com) or docker-compose-v2 (Ubuntu)." "  Installe l'un de ces paquets : docker-compose-plugin (paquets de docker.com) ou docker-compose-v2 (Ubuntu)."
      fi
      say "  https://docs.docker.com/compose/install/linux/" "  https://docs.docker.com/compose/install/linux/"
      [[ "$dry_run" == 1 ]] || exit 1
      ;;
    stopped)
      if [[ "$os" == Darwin ]]; then
        say "  Docker is installed but not running: open Docker Desktop (or OrbStack), wait until it is ready, then run this command again." "  Docker est installé mais éteint : ouvre Docker Desktop (ou OrbStack), attends qu'il soit prêt, puis relance cette commande."
      else
        say "  Docker is installed but does not answer. Start it with: sudo systemctl enable --now docker" "  Docker est installé mais ne répond pas. Démarre-le avec : sudo systemctl enable --now docker"
      fi
      [[ "$dry_run" == 1 ]] || exit 1
      ;;
  esac

  if [[ "$docker_state" == forbidden ]]; then
    # The group exists in /etc/group before the session knows about it: sg opens one that does.
    local groups_now
    groups_now=" $(id -nG "$name") "
    if [[ "$groups_now" != *" docker "* ]]; then
      say "  Your user may not use docker yet. This command allows it, which amounts to administrator rights:" "  Ton utilisateur n'a pas encore le droit d'utiliser docker. Cette commande le lui donne, ce qui équivaut à des droits d'administrateur :"
      printf '    sudo usermod -aG docker %s\n' "$name"
      if [[ "$dry_run" == 0 ]]; then
        confirm "Run it?" "La lancer ?" || die "nothing was changed" "rien n'a été changé"
        sudo usermod -aG docker "$name"
      fi
    fi
    if [[ "$dry_run" == 0 ]]; then
      if [[ -n "${CADRE_INSTALL_AGAIN:-}" || -z "$(command -v sg)" ]]; then
        die "open a new session (log out, then in), then run this command again: docker works only from there" "ouvre une nouvelle session (déconnecte-toi puis reconnecte-toi), puis relance cette commande : docker ne marche qu'à partir de là"
      fi
      say "  Going on in a session that may use docker." "  La suite se passe dans une session qui peut utiliser docker."
      [[ -n "$CADRE_INSTALL_TMP" ]] || CADRE_INSTALL_TMP="$(mktemp -d)"
      fetch install.sh "$CADRE_INSTALL_TMP/install.sh" cadre_install_main
      local line
      line="$(printf '%q ' bash "$CADRE_INSTALL_TMP/install.sh" ${args[@]+"${args[@]}"})"
      CADRE_INSTALL_AGAIN=1 sg docker -c "$line" || exit $?
      say "In this session, cadre works after you log out and in again." "Dans cette session, cadre marchera après une déconnexion puis une reconnexion."
      return 0
    fi
  fi

  # --- Plan ----------------------------------------------------------------------------------------------------------
  setting() { sed -n "s/^[[:space:]]*$1[[:space:]]*=[[:space:]]*//p" "$dir/.env" 2>/dev/null | tail -n 1 | tr -d "\"'\r"; }
  busy() { (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null; }

  local fresh=1 shown_port
  [[ -f "$dir/.env" ]] && fresh=0
  if [[ "$fresh" == 1 && -e "$dir" && -n "$(ls -A "$dir" 2>/dev/null)" && ! -f "$dir/compose.yml" ]]; then
    die "$dir exists and holds something else: choose another --dir" "$dir existe et contient autre chose : choisis un autre --dir"
  fi
  if [[ "$fresh" == 1 && -z "$port" ]]; then
    port=8787
    while busy "$port" && ((port < 8887)); do port=$((port + 1)); done
    [[ "$port" == 8787 ]] || say "  Port 8787 is taken on this machine: $port is used instead." "  Le port 8787 est pris sur cette machine : le $port est utilisé à la place."
  elif [[ "$fresh" == 1 ]] && busy "$port"; then
    die "port $port is taken on this machine: choose another --port" "le port $port est pris sur cette machine : choisis un autre --port"
  fi
  shown_port="${port:-$(setting CADRE_PORT)}"

  title "Plan" "Ce qui va être fait"
  if [[ "$fresh" == 1 ]]; then
    say "  new installation in $dir: compose.yml, .env (settings, readable by you only), data/" "  nouvelle installation dans $dir : compose.yml, .env (réglages, lisibles par toi seul), data/"
  else
    say "  update of $dir: your settings (.env) and your data stay" "  mise à jour de $dir : tes réglages (.env) et tes données restent"
  fi
  say "  the cadre command in $bin" "  la commande cadre dans $bin"
  say "  the server on port ${shown_port:-8787}, started with this machine by docker" "  le serveur sur le port ${shown_port:-8787}, démarré avec la machine par docker"
  [[ -n "$image" ]] && say "  image $image" "  image $image"
  if [[ "$dry_run" == 1 ]]; then
    printf '\n'
    say "Dry run: nothing was changed." "Simulation : rien n'a été changé."
    return 0
  fi
  confirm "Go ahead?" "Continuer ?" || die "nothing was changed" "rien n'a été changé"

  # --- Files ---------------------------------------------------------------------------------------------------------
  title "Files" "Fichiers"
  [[ -n "$CADRE_INSTALL_TMP" ]] || CADRE_INSTALL_TMP="$(mktemp -d)"
  local new_compose="$CADRE_INSTALL_TMP/compose.yml" new_bin="$CADRE_INSTALL_TMP/cadre"
  fetch compose.yml "$new_compose" '^services:'
  fetch cli/cadre "$new_bin" '^main "\$@"'
  if ! grep -q 'CADRE_IMAGE' "$new_compose"; then
    # shellcheck disable=SC2016
    sed 's|^\([[:space:]]*image:[[:space:]]*\)\(ghcr\.io/mbenaiss/cadre[^[:space:]]*\)|\1"${CADRE_IMAGE:-\2}"|' "$new_compose" >"$new_compose.new"
    mv "$new_compose.new" "$new_compose"
  fi

  mkdir -p "$dir/data" "$HOME/.local/bin"
  if [[ -f "$dir/compose.yml" ]] && ! cmp -s "$dir/compose.yml" "$new_compose"; then
    cp "$dir/compose.yml" "$dir/compose.yml.bak"
    say "  compose.yml changed: the previous one is in compose.yml.bak (your own changes belong in compose.override.yml)" "  compose.yml a changé : l'ancien est dans compose.yml.bak (tes changements ont leur place dans compose.override.yml)"
  fi
  cp "$new_compose" "$dir/compose.yml"

  # Replaces or adds one line of .env. The file holds the token: awk reads it, it is on no command line.
  put() {
    local tmp="$dir/.env.new.$$"
    (umask 077 && awk -v key="$1" -v value="$2" '
      $0 ~ "^[[:space:]]*" key "[[:space:]]*=" { if (!done) print key "=" value; done = 1; next }
      { print }
      END { if (!done) print key "=" value }' "$dir/.env" >"$tmp")
    mv "$tmp" "$dir/.env"
  }
  if [[ "$fresh" == 1 ]]; then
    (umask 077 && cat >"$dir/.env" <<'EOF'
# Settings of Cadre. `cadre setup` and `cadre features` write here; run `cadre restart` after a change by hand.
# Address and long-lived access token of Home Assistant.
HA_URL=
HA_TOKEN=
EOF
    )
    put CADRE_PORT "$port"
  fi
  # The server runs as you, so that the files in data/ are yours. With rootless docker, root in a container is you.
  if [[ -z "$(setting CADRE_USER)" ]]; then
    local owner
    owner="$(id -u):$(id -g)"
    [[ "$(docker info -f '{{.SecurityOptions}}' 2>/dev/null)" == *rootless* ]] && owner=0:0
    put CADRE_USER "$owner"
  fi
  if [[ -z "$(setting TZ)" ]]; then
    local zone=""
    if [[ -L /etc/localtime ]]; then zone="$(readlink /etc/localtime)"; zone="${zone##*zoneinfo/}"; elif [[ -r /etc/timezone ]]; then zone="$(head -n 1 /etc/timezone)"; fi
    [[ "$zone" =~ ^[A-Za-z]+(/[A-Za-z0-9_+-]+)*$ ]] && put TZ "$zone"
  fi
  if [[ "$fresh" == 0 && -n "$port" ]]; then put CADRE_PORT "$port"; fi
  if [[ -n "$image" ]]; then put CADRE_IMAGE "$image"; fi
  chmod 600 "$dir/.env"

  # The command remembers where everything is, whatever the options were.
  local text
  while IFS= read -r text || [[ -n "$text" ]]; do
    case "$text" in
      default_home=*) printf 'default_home=%q\n' "$dir" ;;
      source_url=\"https*) printf 'source_url=%q\n' "$source_url" ;;
      *) printf '%s\n' "$text" ;;
    esac
  done <"$new_bin" >"$bin.new.$$"
  chmod 755 "$bin.new.$$"
  mv "$bin.new.$$" "$bin"
  say "  written in $dir and $bin" "  écrits dans $dir et $bin"

  # --- Image ---------------------------------------------------------------------------------------------------------
  title "Server image" "Image du serveur"
  unset HA_URL HA_TOKEN TZ CADRE_PORT CADRE_USER CADRE_IMAGE CADRE_FRAME_TOKEN CADRE_ORIGIN FEATURES IDFM_PRIM_KEY PVE_TOKEN
  if ! (cd "$dir" && docker compose pull </dev/null); then
    local wanted
    wanted="$(cd "$dir" && docker compose config --images 2>/dev/null | head -n 1)" || true
    docker image inspect "${wanted:-none}" >/dev/null 2>&1 ||
      die "the image could not be downloaded (see above). Run this command again: your settings stay" "l'image n'a pas pu être téléchargée (voir ci-dessus). Relance cette commande : tes réglages restent"
    say "  not downloaded: the copy already on this machine is used" "  pas téléchargée : la copie déjà présente sur cette machine est utilisée"
  fi

  export CADRE_LANGUAGE="$lang" CADRE_HOME="$dir"
  local in_path=0 profile
  case ":$PATH:" in *":$HOME/.local/bin:"*) in_path=1 ;; esac
  if [[ -n "$(setting HA_TOKEN)" ]]; then
    title "Restart" "Redémarrage"
    bash "$bin" restart </dev/null
    printf '\n'
    say "Cadre is up to date. Change anything with: cadre" "Cadre est à jour. Pour changer un réglage : cadre"
  elif [[ "$yes" != 1 ]] && has_tty; then
    # The terminal, not the pipe from curl: the setup reads the keys one at a time.
    bash "$bin" setup </dev/tty >/dev/tty 2>&1 || say "The setup stopped: run cadre setup to go on." "L'installation s'est arrêtée : lance cadre setup pour la reprendre."
  else
    printf '\n'
    say "Installed. Now connect it to Home Assistant: cadre setup" "Installé. Relie-le maintenant à Home Assistant : cadre setup"
    say "Without a terminal: cadre setup --ha-url http://192.0.2.10:8123 --token-stdin < token-file" "Sans terminal : cadre setup --ha-url http://192.0.2.10:8123 --token-stdin < fichier-du-jeton"
  fi

  if [[ "$in_path" == 0 ]]; then
    case "${SHELL:-}" in */zsh) profile="$HOME/.zshrc" ;; */bash) profile="$HOME/.bashrc" ;; *) profile="$HOME/.profile" ;; esac
    printf '\n'
    say "The cadre command is not in your PATH yet. Add it, then open a new terminal:" "La commande cadre n'est pas encore dans ton PATH. Ajoute-la, puis ouvre un nouveau terminal :"
    # shellcheck disable=SC2016
    printf '  echo '\''export PATH="$HOME/.local/bin:$PATH"'\'' >> %s\n' "$profile"
  fi
}

# Braces make bash read this whole line before running it: a download cut short runs nothing.
{ cadre_install_main "$@"; }
