import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

export const REPO = resolve(import.meta.dir, "../..");
const DOCKER = `#!/bin/bash
# Stands for docker: writes down its arguments, and remembers what runs.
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
    image="$(sed -n 's/^WALLFRAME_IMAGE=//p' .env)"
    [[ -n "$image" ]] && grep -q WALLFRAME_IMAGE compose.yml && echo "$image" || echo "ghcr.io/mbenaiss/wallframe:latest" ;;
  "compose up")
    [[ -f "$FAKE_DIR/port-taken" ]] && { echo "Bind for 0.0.0.0:8787 failed: port is already allocated" >&2; exit 1; }
    echo running >"$state"; echo "Container wallframe Started" >&2 ;;
  "compose exec") [[ -f "$state" ]] && echo 042917 || exit 1 ;;
  "compose down") rm -f "$state" ;;
  "compose logs") echo "Wallframe listens on port 8787" ;;
  "image inspect") [[ "$*" == *-f* ]] && echo "1.4.0"; exit 0 ;;
  "image rm") exit 0 ;;
  *) exit 1 ;;
esac
`;

// All that the scripts may use besides the fakes: a docker, a sg or a sudo of this machine must stay out of reach.
const TOOLS = ["awk", "bash", "cat", "chmod", "cmp", "cp", "curl", "env", "grep", "head", "ls", "mkdir", "mktemp", "mv", "readlink", "rm", "rmdir", "sed", "tail", "tr"];

function freePort(): number {
  const s = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response() });
  const port = s.port!;
  s.stop(true);
  return port;
}

/** An empty computer: its own home, a fake docker, and names that resolve without touching the network. */
export class Computer {
  readonly dir = realpathSync(mkdtempSync(join(tmpdir(), "wallframe-cli-")));
  readonly home = join(this.dir, "home");
  readonly wallframe = join(this.home, "wallframe");
  readonly bin = join(this.home, ".local/bin/wallframe");
  /** Free here: the installer looks for a port that nothing uses, and 8787 may be taken by a real frame. */
  readonly port = freePort();
  readonly address = `http://192.0.2.30:${this.port}`;
  env: Record<string, string>;

  constructor() {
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
    // The server answers once docker has started it.
    rmSync(join(this.dir, "bin/curl"));
    this.command("curl", `#!/bin/bash\n[[ "$*" == *"/health" ]] || exec ${Bun.which("curl")} "$@"\n[[ -f "$FAKE_DIR/state" && ! -f "$FAKE_DIR/broken" ]] && echo '{"ok":true,"version":"1.4.0"}' || exit 7\n`);
    this.command("sleep", "#!/bin/bash\n");
    this.command("sudo", `#!/bin/bash\nprintf '%s\\n' "sudo $*" >>"$FAKE_DIR/log"\n`);
    this.env = {
      HOME: this.home, PATH: `${this.dir}/bin`, WALLFRAME_INSTALL_PORT: String(this.port), LANG: "en_US.UTF-8", TERM: "xterm", NO_COLOR: "1", SHELL: "/bin/zsh",
      WALLFRAME_SOURCE_URL: `file://${this.source()}`, FAKE_DIR: this.dir,
    };
  }

  /** What GitHub would serve. compose.yml is a copy of ours, so that its owner can change it without breaking these tests. */
  source(): string {
    const dir = join(this.dir, "source");
    if (existsSync(dir)) return dir;
    mkdirSync(join(dir, "cli"), { recursive: true });
    writeFileSync(join(dir, "cli/wallframe"), readFileSync(join(REPO, "cli/wallframe")));
    writeFileSync(join(dir, "install.sh"), readFileSync(join(REPO, "install.sh")));
    writeFileSync(join(dir, "compose.yml"), "services:\n  wallframe:\n    image: ghcr.io/mbenaiss/wallframe:latest\n    env_file: .env\n");
    return dir;
  }

  command(name: string, text: string) {
    writeFileSync(join(this.dir, "bin", name), text);
    chmodSync(join(this.dir, "bin", name), 0o755);
  }
  remove(name: string) { rmSync(join(this.dir, "bin", name)); }
  flag(name: string) { writeFileSync(join(this.dir, name), ""); }
  get log() { const f = join(this.dir, "log"); return existsSync(f) ? readFileSync(f, "utf8") : ""; }
  read(path: string) { return readFileSync(join(this.wallframe, path), "utf8"); }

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
