#!/usr/bin/env bash
# One-line installer of Wallframe, a wall frame for Home Assistant (see cli/README.md):
#   curl -fsSL https://raw.githubusercontent.com/mbenaiss/wallframe/main/install.sh | bash
#   curl -fsSL https://raw.githubusercontent.com/mbenaiss/wallframe/main/install.sh | bash -s -- --help
# It fetches compose.yml and the `wallframe` command, then starts the server. Everything else is set on the screen.
# Written for bash 3.2 (macOS's /bin/bash).

wallframe_usage() {
  if [[ "$lang" == fr ]]; then
    cat <<'EOF'
usage : install.sh [options]        (depuis curl : curl -fsSL <url> | bash -s -- [options])
  --yes, -y        aucune question, commandes sudo comprises (WALLFRAME_INSTALL_YES=1)
  --dir <chemin>   dossier de Wallframe, ~/wallframe par défaut (WALLFRAME_HOME)
  --port <n>       port du serveur, 8787 par défaut (WALLFRAME_INSTALL_PORT)
  --image <image>  autre image du serveur (WALLFRAME_INSTALL_IMAGE)
  --ref <ref>      branche, étiquette ou commit d'où viennent les fichiers (WALLFRAME_INSTALL_REF)
  --dry-run        montre ce qui serait fait et ne change rien

Relancer la même commande met à jour et garde tes réglages. Pour désinstaller : wallframe uninstall
EOF
  else
    cat <<'EOF'
usage: install.sh [options]         (from curl: curl -fsSL <url> | bash -s -- [options])
  --yes, -y        no question, sudo commands included (WALLFRAME_INSTALL_YES=1)
  --dir <path>     folder of Wallframe, ~/wallframe by default (WALLFRAME_HOME)
  --port <n>       port of the server, 8787 by default (WALLFRAME_INSTALL_PORT)
  --image <image>  another image of the server (WALLFRAME_INSTALL_IMAGE)
  --ref <ref>      branch, tag or commit the files come from (WALLFRAME_INSTALL_REF)
  --dry-run        shows what would be done and changes nothing

Running the same command again updates and keeps your settings. To uninstall: wallframe uninstall
EOF
  fi
}

wallframe_install_main() {
  set -euo pipefail

  local lang="${WALLFRAME_LANGUAGE:-${LC_ALL:-${LC_MESSAGES:-${LANG:-}}}}"
  case "$lang" in [fF][rR]*) lang=fr ;; *) lang=en ;; esac

  tr_() { if [[ "$lang" == fr ]]; then printf '%s' "$2"; else printf '%s' "$1"; fi; }
  say() { printf '%s\n' "$(tr_ "$1" "$2")"; }
  ok() { printf '  \342\234\223 %s\n' "$(tr_ "$1" "$2")"; }
  die() { printf 'install: %s\n' "$(tr_ "$1" "$2")" >&2; exit 1; }

  local args=("$@")
  local yes="${WALLFRAME_INSTALL_YES:-0}" dir="${WALLFRAME_HOME:-}" bin="$HOME/.local/bin/wallframe" ref="${WALLFRAME_INSTALL_REF:-}" image="${WALLFRAME_INSTALL_IMAGE:-}"
  local port="${WALLFRAME_INSTALL_PORT:-}" dry_run=0
  while (($#)); do
    case "$1" in
      --dir | --ref | --image | --port)
        [[ -n "${2:-}" ]] || die "$1 needs a value" "$1 demande une valeur"
        case "$1" in --dir) dir="$2" ;; --ref) ref="$2" ;; --image) image="$2" ;; --port) port="$2" ;; esac
        shift 2 ;;
      -y | --yes) yes=1; shift ;;
      --dry-run) dry_run=1; shift ;;
      -h | --help) wallframe_usage; return 0 ;;
      *) printf 'install: %s\n\n' "$(tr_ "unknown option $1" "option inconnue : $1")" >&2; wallframe_usage >&2; return 2 ;;
    esac
  done
  [[ -z "$port" ]] || { [[ "$port" =~ ^[1-9][0-9]{0,4}$ ]] && ((port < 65536)); } || die "--port must be a number up to 65535" "--port doit être un nombre jusqu'à 65535"
  [[ -z "$image" || "$image" =~ ^[A-Za-z0-9][A-Za-z0-9._/:@-]*$ ]] || die "--image is not the name of an image" "--image n'est pas un nom d'image"
  [[ -z "$ref" || "$ref" =~ ^[A-Za-z0-9][A-Za-z0-9._/-]*$ ]] || die "--ref is not a branch, a tag or a commit" "--ref n'est ni une branche, ni une étiquette, ni un commit"
  # A new run without --dir goes on with the folder of the first one: the wallframe command knows it.
  # shellcheck disable=SC2154
  if [[ -z "$dir" ]] && grep -q '^default_home=' "$bin" 2>/dev/null; then
    dir="$(eval "$(grep '^default_home=' "$bin" | head -n 1)" && printf '%s' "$default_home")"
  fi
  dir="${dir:-$HOME/wallframe}"
  [[ "$dir" == /* ]] || dir="$PWD/$dir"
  while [[ "$dir" == */ && "$dir" != / ]]; do dir="${dir%/}"; done
  # Docker reads a colon as the end of the path.
  case "$dir" in / | "$HOME" | *:* | *\"* | *\\* | *$'\n'*) die "$dir cannot be the folder of Wallframe: choose another --dir" "$dir ne peut pas être le dossier de Wallframe : choisis un autre --dir" ;; esac

  # A fork or a local copy can be used with WALLFRAME_SOURCE_URL. `wallframe update` gives it too, so that a ref is kept.
  local source_url="${WALLFRAME_SOURCE_URL:-https://raw.githubusercontent.com/mbenaiss/wallframe/main}"
  [[ -z "$ref" ]] || source_url="https://raw.githubusercontent.com/mbenaiss/wallframe/$ref"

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
  WALLFRAME_INSTALL_TMP=""
  trap 'if [[ -n "${WALLFRAME_INSTALL_TMP:-}" ]]; then rm -rf "$WALLFRAME_INSTALL_TMP"; fi' EXIT
  # A page cut short or an error page must not replace a file that works: each one has a line to find in it.
  fetch() {
    curl -fsSL "$source_url/$1" -o "$2" </dev/null || die "cannot download $source_url/$1" "impossible de télécharger $source_url/$1"
    grep -q "$3" "$2" || die "$source_url/$1 is not the expected file" "$source_url/$1 n'est pas le fichier attendu"
  }

  local os distro="" name os_release="${WALLFRAME_OS_RELEASE:-/etc/os-release}"
  os="$(uname -s)"
  # shellcheck disable=SC1090
  [[ "$os" == Linux && -r "$os_release" ]] && distro="$(. "$os_release" && printf ' %s %s ' "${ID:-}" "${ID_LIKE:-}")"
  name="$(id -un)"

  printf '\n  Wallframe\n\n'

  # --- Docker --------------------------------------------------------------------------------------------------------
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
    ready) ok "Docker" "Docker" ;;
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
          WALLFRAME_INSTALL_TMP="$(mktemp -d)"
          curl -fsSL https://get.docker.com -o "$WALLFRAME_INSTALL_TMP/get-docker.sh" </dev/null || die "cannot download https://get.docker.com" "impossible de télécharger https://get.docker.com"
          ${as_root:+sudo} sh "$WALLFRAME_INSTALL_TMP/get-docker.sh" </dev/null || die "the installation of Docker failed (see above)" "l'installation de Docker a échoué (voir ci-dessus)"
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
      if [[ -n "${WALLFRAME_INSTALL_AGAIN:-}" || -z "$(command -v sg)" ]]; then
        die "open a new session (log out, then in), then run this command again: docker works only from there" "ouvre une nouvelle session (déconnecte-toi puis reconnecte-toi), puis relance cette commande : docker ne marche qu'à partir de là"
      fi
      say "  Going on in a session that may use docker." "  La suite se passe dans une session qui peut utiliser docker."
      [[ -n "$WALLFRAME_INSTALL_TMP" ]] || WALLFRAME_INSTALL_TMP="$(mktemp -d)"
      fetch install.sh "$WALLFRAME_INSTALL_TMP/install.sh" wallframe_install_main
      local line
      line="$(printf '%q ' bash "$WALLFRAME_INSTALL_TMP/install.sh" ${args[@]+"${args[@]}"})"
      WALLFRAME_INSTALL_AGAIN=1 sg docker -c "$line" || exit $?
      say "In this session, wallframe works after you log out and in again." "Dans cette session, wallframe marchera après une déconnexion puis une reconnexion."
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
  shown_port="${port:-$(setting WALLFRAME_PORT)}"

  if [[ "$dry_run" == 1 ]]; then
    say "  Would install or update $dir and $bin, on port ${shown_port:-8787}. Nothing was changed." "  Installerait ou mettrait à jour $dir et $bin, sur le port ${shown_port:-8787}. Rien n'a été changé."
    return 0
  fi

  # --- Files ---------------------------------------------------------------------------------------------------------
  [[ -n "$WALLFRAME_INSTALL_TMP" ]] || WALLFRAME_INSTALL_TMP="$(mktemp -d)"
  local new_compose="$WALLFRAME_INSTALL_TMP/compose.yml" new_bin="$WALLFRAME_INSTALL_TMP/wallframe"
  fetch compose.yml "$new_compose" '^services:'
  fetch cli/wallframe "$new_bin" '^main "\$@"'
  if ! grep -q 'WALLFRAME_IMAGE' "$new_compose"; then
    # shellcheck disable=SC2016
    sed 's|^\([[:space:]]*image:[[:space:]]*\)\(ghcr\.io/mbenaiss/wallframe[^[:space:]]*\)|\1"${WALLFRAME_IMAGE:-\2}"|' "$new_compose" >"$new_compose.new"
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
# How Docker runs Wallframe. Home Assistant and the rest are set on the screen. After a change here: wallframe restart
EOF
    )
    put WALLFRAME_PORT "$port"
  fi
  # The server runs as you, so that the files in data/ are yours. With rootless docker, root in a container is you.
  if [[ -z "$(setting WALLFRAME_USER)" ]]; then
    local owner
    owner="$(id -u):$(id -g)"
    [[ "$(docker info -f '{{.SecurityOptions}}' 2>/dev/null)" == *rootless* ]] && owner=0:0
    put WALLFRAME_USER "$owner"
  fi
  if [[ -z "$(setting TZ)" ]]; then
    local zone=""
    if [[ -L /etc/localtime ]]; then zone="$(readlink /etc/localtime)"; zone="${zone##*zoneinfo/}"; elif [[ -r /etc/timezone ]]; then zone="$(head -n 1 /etc/timezone)"; fi
    [[ "$zone" =~ ^[A-Za-z]+(/[A-Za-z0-9_+-]+)*$ ]] && put TZ "$zone"
  fi
  if [[ "$fresh" == 0 && -n "$port" ]]; then put WALLFRAME_PORT "$port"; fi
  if [[ -n "$image" ]]; then put WALLFRAME_IMAGE "$image"; fi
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

  # --- Server --------------------------------------------------------------------------------------------------------
  unset HA_URL HA_TOKEN TZ WALLFRAME_PORT WALLFRAME_USER WALLFRAME_IMAGE WALLFRAME_FRAME_TOKEN WALLFRAME_ORIGIN FEATURES IDFM_PRIM_KEY PVE_TOKEN
  say "  … Downloading" "  … Téléchargement"
  if ! (cd "$dir" && docker compose pull -q </dev/null >"$WALLFRAME_INSTALL_TMP/pull.log" 2>&1); then
    local wanted
    wanted="$(cd "$dir" && docker compose config --images 2>/dev/null | head -n 1)" || true
    if ! docker image inspect "${wanted:-none}" >/dev/null 2>&1; then
      cat "$WALLFRAME_INSTALL_TMP/pull.log" >&2
      die "the image could not be downloaded (see above). Run this command again: your settings stay" "l'image n'a pas pu être téléchargée (voir ci-dessus). Relance cette commande : tes réglages restent"
    fi
    ok "Image already on this machine" "Image déjà présente sur cette machine"
  fi

  export WALLFRAME_LANGUAGE="$lang" WALLFRAME_HOME="$dir"
  local in_path=0 profile
  case ":$PATH:" in *":$HOME/.local/bin:"*) in_path=1 ;; esac
  bash "$bin" restart </dev/null >/dev/null || exit 1
  ok "Server" "Serveur"
  if [[ "$fresh" == 1 ]]; then
    bash "$bin" pair </dev/null
    say "  Android app: https://github.com/mbenaiss/wallframe/releases/latest" "  Application Android : https://github.com/mbenaiss/wallframe/releases/latest"
    say "  Or open the address in any browser. Everything else is set there." "  Ou ouvre l'adresse dans un navigateur. Tout le reste se règle là."
  fi

  if [[ "$in_path" == 0 ]]; then
    case "${SHELL:-}" in */zsh) profile="$HOME/.zshrc" ;; */bash) profile="$HOME/.bashrc" ;; *) profile="$HOME/.profile" ;; esac
    printf '\n'
    say "  To use the wallframe command, add it to your PATH and open a new terminal:" "  Pour utiliser la commande wallframe, ajoute-la à ton PATH et ouvre un nouveau terminal :"
    # shellcheck disable=SC2016
    printf '    echo '\''export PATH="$HOME/.local/bin:$PATH"'\'' >> %s\n' "$profile"
  fi
  printf '\n'
}

# Braces make bash read this whole line before running it: a download cut short runs nothing.
{ wallframe_install_main "$@"; }
