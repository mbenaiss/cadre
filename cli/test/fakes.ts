import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

export const REPO = resolve(import.meta.dir, "../..");
/** Long, like a real one, to see what it does to the screen. */
export const TOKEN = `eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.${"c2Fsb24tY2hhbWJyZS1jdWlzaW5l".repeat(5)}.kq3Yw7Zt1pXv`;
export const HA_ADDRESS = "http://192.0.2.10:8123";
export const FRAME_TOKEN = "jeton-du-cadre-du-salon";

export const HOUSE = {
  rooms: [{ name: "Salon", areas: ["salon"], temp: "sensor.salon_temperature", hum: "sensor.salon_humidite", light: "light.salon" },
    { name: "Chambre de Zoe", areas: ["chambre_de_zoe"], temp: "sensor.zoe_temperature", light: "light.zoe", bedroom: true }],
  lights: [{ id: "light.salon", name: "Salon" }, { id: "light.zoe", name: "Zoe" }],
  calendars: [{ id: "calendar.famille", name: "Famille", color: "#D9382C" }],
  doors: [{ id: "binary_sensor.porte_entree", name: "Porte d'entrée" }],
  music: { configEntry: "01HZX3", players: [{ id: "media_player.salon", name: "Salon" }] },
  features: { photos: true, metro: false, football: true },
};

/** Home Assistant, as far as the setup talks to it. */
export function fakeHomeAssistant() {
  return Bun.serve({
    port: 0, hostname: "127.0.0.1",
    fetch(req) {
      const { pathname } = new URL(req.url);
      if (pathname === "/manifest.json") return Response.json({ name: "Home Assistant", short_name: "Home Assistant" });
      if (req.headers.get("authorization") !== `Bearer ${TOKEN}`) return new Response("401: Unauthorized", { status: 401 });
      if (pathname === "/api/config") return Response.json({ version: "2026.12.1", location_name: "Maison Martin", time_zone: "Europe/Paris" });
      return new Response("", { status: 404 });
    },
  });
}

/** The server of the frame, with the routes of the command. */
export function fakeCadre(state: { seen?: string } = {}) {
  return Bun.serve({
    port: 0, hostname: "127.0.0.1",
    fetch(req) {
      const key = `${req.method} ${new URL(req.url).pathname}`;
      if (key === "GET /health") return Response.json({ ok: true });
      if (req.headers.get("authorization") !== `Bearer ${FRAME_TOKEN}`) return Response.json({ error: "unauthorized" }, { status: 401 });
      if (key === "GET /config") return Response.json(HOUSE);
      if (key === "POST /pair/new") return Response.json({ code: "042917", validMinutes: 15 });
      if (key === "GET /icloud/state") return Response.json({ state: "login_required", account: null, syncedAt: null });
      if (key === "GET /frame/seen") return Response.json({ at: state.seen ?? null });
      return Response.json({ error: "not found" }, { status: 404 });
    },
  });
}

const DOCKER = `#!/bin/bash
# Stands for docker: writes down its arguments, remembers what runs, and runs cli/main.ts here instead of in a container.
printf '%s\\n' "docker $*" >>"$FAKE_DIR/log"
state="$FAKE_DIR/state"
case "$1 \${2:-}" in
  "info "*)
    [[ -f "$FAKE_DIR/stopped" ]] && { echo "Cannot connect to the Docker daemon" >&2; exit 1; }
    [[ -f "$FAKE_DIR/forbidden" ]] && { echo "permission denied while trying to connect" >&2; exit 1; }
    exit 0 ;;
  "compose version") exit 0 ;;
  "compose pull") [[ -f "$FAKE_DIR/no-registry" ]] && exit 1; exit 0 ;;
  "compose config")
    image="$(sed -n 's/^CADRE_IMAGE=//p' .env)"
    [[ -n "$image" ]] && grep -q CADRE_IMAGE compose.yml && echo "$image" || echo "ghcr.io/mbenaiss/cadre:latest" ;;
  "compose up")
    [[ -f "$FAKE_DIR/port-taken" ]] && { echo "Bind for 0.0.0.0:8787 failed: port is already allocated" >&2; exit 1; }
    mkdir -p data/state; printf '%s' "$FAKE_FRAME_TOKEN" >data/state/frame-token; echo running >"$state" ;;
  "compose ps")
    [[ -f "$state" ]] || exit 0
    [[ "$*" == *"--status running"* && "$(cat "$state")" != running ]] || echo 4f1c2d3e5a6b ;;
  "compose down") rm -f "$state" ;;
  "compose logs") echo "Cadre listens on port 8787" ;;
  "image inspect") [[ "$*" == *-f* ]] && echo "1.4.0"; exit 0 ;;
  "image rm") exit 0 ;;
  "run "*)
    shift; vars=()
    while (($#)); do
      case "$1" in
        bun) shift; break ;;
        -e) vars+=("$2"); shift 2 ;;
        -v) vars+=("CADRE_MOUNT=\${2%:/cadre}"); shift 2 ;;
        *) shift ;;
      esac
    done
    main="$1"; shift
    # Docker gives the container a terminal of its own. Bun on macOS cannot wait for keys on /dev/tty, only on its real name.
    if [[ -t 0 ]]; then exec <"/dev/$(ps -o tty= -p $$ | tr -d ' ')"; fi
    exec env "\${vars[@]}" "$FAKE_BUN" --preload "$FAKE_REPO/cli/test/preload.ts" "\${main/\\/app/$FAKE_REPO}" "$@" ;;
  *) exit 1 ;;
esac
`;

// All that the scripts may use besides the fakes: a docker, a sg or a sudo of this machine must stay out of reach.
const TOOLS = ["awk", "bash", "cat", "chmod", "cmp", "cp", "curl", "env", "grep", "head", "ls", "mkdir", "mktemp", "mv", "ps", "readlink", "rm", "rmdir", "sed", "tail", "tr"];

function freePort(): number {
  const s = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response() });
  const port = s.port!;
  s.stop(true);
  return port;
}

/** An empty computer: its own home, a fake docker, and names that resolve without touching the network. */
export class Computer {
  readonly dir = realpathSync(mkdtempSync(join(tmpdir(), "cadre-cli-")));
  readonly home = join(this.dir, "home");
  readonly cadre = join(this.home, "cadre");
  readonly bin = join(this.home, ".local/bin/cadre");
  /** Free here: the installer looks for a port that nothing uses, and 8787 may be taken by a real frame. */
  readonly port = freePort();
  readonly address = `http://192.0.2.30:${this.port}`;
  env: Record<string, string>;

  constructor(servers: { ha?: number; cadre?: number } = {}) {
    mkdirSync(join(this.dir, "bin"), { recursive: true });
    mkdirSync(this.home);
    for (const tool of TOOLS) symlinkSync(Bun.which(tool)!, join(this.dir, "bin", tool));
    this.command("docker", DOCKER);
    this.command("id", `#!/bin/bash\ncase "$1" in -un) echo julie ;; -nG) echo "julie users" ;; -u) echo ${process.getuid!()} ;; -g) echo ${process.getgid!()} ;; esac\n`);
    this.command("hostname", "#!/bin/bash\nexit 1\n");
    this.command("uname", `#!/bin/bash\necho "\${FAKE_UNAME:-Darwin}"\n`);
    this.command("route", `#!/bin/bash\necho "  interface: en0"\n`);
    this.command("ipconfig", `#!/bin/bash\necho 192.0.2.30\n`);
    this.command("ip", `#!/bin/bash\necho "192.0.2.1 via 192.0.2.254 dev eth0 src 192.0.2.30 uid 1000"\n`);
    this.command("dscacheutil", `#!/bin/bash\n[[ "$5" == homeassistant.local ]] && printf 'name: homeassistant.local\\nip_address: 192.0.2.10\\n'\n`);
    this.command("getent", `#!/bin/bash\n[[ "$2" == homeassistant.local ]] && echo "192.0.2.10 STREAM homeassistant.local"\n`);
    this.command("sudo", `#!/bin/bash\nprintf '%s\\n' "sudo $*" >>"$FAKE_DIR/log"\n`);
    this.env = {
      HOME: this.home, PATH: `${this.dir}/bin`, CADRE_INSTALL_PORT: String(this.port), LANG: "en_US.UTF-8", TERM: "xterm", NO_COLOR: "1", SHELL: "/bin/zsh",
      CADRE_SOURCE_URL: `file://${this.source()}`, FAKE_DIR: this.dir, FAKE_BUN: process.execPath, FAKE_REPO: REPO, FAKE_FRAME_TOKEN: FRAME_TOKEN,
      FAKE_HA: String(servers.ha ?? 9), FAKE_CADRE: String(servers.cadre ?? 9),
    };
  }

  /** What GitHub would serve. compose.yml is a copy of ours, so that its owner can change it without breaking these tests. */
  source(): string {
    const dir = join(this.dir, "source");
    if (existsSync(dir)) return dir;
    mkdirSync(join(dir, "cli"), { recursive: true });
    writeFileSync(join(dir, "cli/cadre"), readFileSync(join(REPO, "cli/cadre")));
    writeFileSync(join(dir, "install.sh"), readFileSync(join(REPO, "install.sh")));
    writeFileSync(join(dir, "compose.yml"), "services:\n  cadre:\n    image: ghcr.io/mbenaiss/cadre:latest\n    env_file: .env\n");
    return dir;
  }

  command(name: string, text: string) {
    writeFileSync(join(this.dir, "bin", name), text);
    chmodSync(join(this.dir, "bin", name), 0o755);
  }
  remove(name: string) { rmSync(join(this.dir, "bin", name)); }
  flag(name: string) { writeFileSync(join(this.dir, name), ""); }
  get log() { const f = join(this.dir, "log"); return existsSync(f) ? readFileSync(f, "utf8") : ""; }
  read(path: string) { return readFileSync(join(this.cadre, path), "utf8"); }

  /** Runs a script with the bash of macOS and no terminal at all, as a scheduled task would. */
  async run(script: string, args: string[], options: { stdin?: string; env?: Record<string, string> } = {}) {
    const p = Bun.spawn(["/bin/bash", script, ...args], {
      env: { ...this.env, ...options.env }, cwd: this.dir, detached: true, stdin: new Blob([options.stdin ?? ""]), stdout: "pipe", stderr: "pipe" });
    const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
    return { out, err, code };
  }
  install = (args: string[] = [], options = {}) => this.run(join(this.source(), "install.sh"), args, options);
  cli = (args: string[] = [], options = {}) => this.run(this.bin, args, options);

  dispose() { rmSync(this.dir, { recursive: true, force: true }); }
}
