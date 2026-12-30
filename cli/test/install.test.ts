import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Computer, FRAME_TOKEN, HA_ADDRESS, TOKEN, fakeCadre, fakeHomeAssistant } from "./fakes.ts";

let ha: ReturnType<typeof fakeHomeAssistant>, cadre: ReturnType<typeof fakeCadre>, pc: Computer;
beforeEach(() => { ha = fakeHomeAssistant(); cadre = fakeCadre(); pc = new Computer({ ha: ha.port, cadre: cadre.port }); });
afterEach(() => { ha.stop(true); cadre.stop(true); pc.dispose(); });

const setUp = async () => {
  expect((await pc.install(["--yes"])).code).toBe(0);
  const r = await pc.cli(["setup", "--ha-url", HA_ADDRESS, "--token-stdin"], { stdin: `${TOKEN}\n` });
  expect(r.err).toBe("");
  expect(r.code).toBe(0);
  return r;
};

test("the dry run shows the plan and writes nothing", async () => {
  const r = await pc.install(["--dry-run"]);
  expect(r.code).toBe(0);
  expect(r.out).toContain(pc.cadre);
  expect(readdirSync(pc.home)).toEqual([]);
  expect(pc.log).not.toMatch(/pull|up|run/);
});

test("without a terminal nor --yes, nothing is installed", async () => {
  const r = await pc.install();
  expect(r.code).toBe(1);
  expect(r.err).toContain("--yes");
  expect(readdirSync(pc.home)).toEqual([]);
});

test("a download cut anywhere runs nothing", async () => {
  const text = await Bun.file(join(pc.source(), "install.sh")).text();
  for (const part of [0.3, 0.7, 0.97]) {
    writeFileSync(join(pc.dir, "cut.sh"), text.slice(0, Math.floor(text.length * part)));
    await pc.run(join(pc.dir, "cut.sh"), ["--yes"]);
  }
  writeFileSync(join(pc.dir, "cut.sh"), text.slice(0, text.lastIndexOf("}")));
  await pc.run(join(pc.dir, "cut.sh"), ["--yes"]);
  expect(readdirSync(pc.home)).toEqual([]);
  expect(pc.log).toBe("");
});

test("installs the files, with the settings readable by the user only", async () => {
  const r = await pc.install(["--yes"]);
  expect(r.err).toBe("");
  expect(r.code).toBe(0);
  expect(statSync(join(pc.cadre, ".env")).mode & 0o777).toBe(0o600);
  expect(pc.read(".env")).toContain(`CADRE_PORT=${pc.port}`);
  expect(pc.read(".env")).toContain(`CADRE_USER=${process.getuid!()}:${process.getgid!()}`);
  expect(existsSync(join(pc.cadre, "data"))).toBe(true);
  expect(statSync(pc.bin).mode & 0o111).toBe(0o111);
  expect(r.out).toContain("cadre setup");
  expect(r.out).toContain(".zshrc");
  expect((await pc.cli(["--help"])).out).toContain("cadre pair");
});

test("works when it is piped, and speaks French", async () => {
  const text = await Bun.file(join(pc.source(), "install.sh")).text();
  const r = await pc.run("/dev/stdin", ["--yes"], { stdin: text, env: { LANG: "fr_FR.UTF-8" } });
  expect(r.code).toBe(0);
  expect(r.out).toContain("Ce qui va être fait");
  expect(existsSync(pc.bin)).toBe(true);
});

test("the setup of a script writes the token to .env and nowhere else", async () => {
  const r = await setUp();
  expect(pc.read(".env")).toContain(`HA_TOKEN=${TOKEN}\n`);
  expect(pc.read(".env")).toContain(`HA_URL=${HA_ADDRESS}\n`);
  expect(statSync(join(pc.cadre, ".env")).mode & 0o777).toBe(0o600);
  expect(r.out).toContain("Maison Martin");
  expect(r.out).toContain("2 room(s), 2 light(s), 1 calendar(s), 4 sensor(s), 1 music player(s)");
  expect(r.out).toContain("042 917");
  expect(r.out).toContain(pc.address);
  expect(r.out + r.err).not.toContain(TOKEN);
  expect(pc.log).not.toContain(TOKEN);
  expect(pc.log).not.toContain(FRAME_TOKEN);
  // The container of the command cannot drive docker.
  expect(pc.log).not.toContain("docker.sock");
});

test.each(["Darwin", "Linux"])("%s: homeassistant.local becomes the address that this machine finds", async (system) => {
  pc.env.FAKE_UNAME = system;
  await pc.install(["--yes"]);
  // The name does not resolve in the container.
  const r = await pc.cli(["setup", "--ha-url=http://homeassistant.local:8123", "--token-stdin"], { stdin: TOKEN });
  expect(r.code).toBe(0);
  expect(pc.read(".env")).toContain(`HA_URL=${HA_ADDRESS}\n`);
  expect(r.out).toContain(pc.address);
}, 20_000);

test("a refused token changes nothing", async () => {
  await pc.install(["--yes"]);
  const before = pc.read(".env");
  const r = await pc.cli(["setup", "--ha-url", HA_ADDRESS, "--token-stdin"], { stdin: "eyJhbGciOiJIUzI1NiJ9.incomplet" });
  expect(r.code).toBe(1);
  expect(r.err).toContain("refuses this token");
  expect(pc.read(".env")).toBe(before);
  expect(pc.log).not.toContain("compose up");
});

test("a second run updates and keeps the settings and the folder", async () => {
  const elsewhere = join(pc.home, "écran mural");
  expect((await pc.install(["--yes", "--dir", elsewhere, "--image", "registry.example.org/cadre:beta"])).code).toBe(0);
  delete pc.env.CADRE_INSTALL_PORT;
  const env = join(elsewhere, ".env");
  writeFileSync(env, `# ma maison\n${await Bun.file(env).text()}HA_TOKEN=${TOKEN}\n`);
  writeFileSync(join(elsewhere, "data/config.json"), `{"football":{"teamId":"86"}}`);
  const before = await Bun.file(env).text();
  writeFileSync(join(pc.source(), "compose.yml"), "services:\n  cadre:\n    image: ghcr.io/mbenaiss/cadre:latest\n    env_file: .env\n    restart: always\n");
  const r = await pc.install(["--yes"]);
  expect(r.err).toBe("");
  expect(r.code).toBe(0);
  expect(await Bun.file(env).text()).toBe(before);
  expect(await Bun.file(join(elsewhere, "data/config.json")).text()).toBe(`{"football":{"teamId":"86"}}`);
  expect(await Bun.file(join(elsewhere, "compose.yml")).text()).toContain("restart: always");
  expect(existsSync(join(elsewhere, "compose.yml.bak"))).toBe(true);
  expect(existsSync(pc.cadre)).toBe(false);
  expect(pc.log).toContain("up -d --force-recreate");
  expect(pc.log).toContain("registry.example.org/cadre:beta bun /app/cli/main.ts wait");
  // The update of the command itself takes the same way.
  expect((await pc.cli(["update"])).code).toBe(0);
  expect(await Bun.file(env).text()).toBe(before);
});

test("an image built on this machine is used when it cannot be downloaded", async () => {
  pc.flag("no-registry");
  const r = await pc.install(["--yes", "--image", "cadre:local"]);
  expect(r.code).toBe(0);
  expect(r.out).toContain("already on this machine");
});

test("never writes into a folder that holds something else", async () => {
  const r = await pc.install(["--yes", "--dir", pc.dir]);
  expect(r.code).toBe(1);
  expect(existsSync(join(pc.dir, ".env"))).toBe(false);
  expect((await pc.install(["--yes", "--dir", pc.home])).code).toBe(1);
});

test("without docker: explained on a Mac, offered on Debian, never run without a yes", async () => {
  pc.remove("docker");
  const mac = await pc.install(["--yes"]);
  expect(mac.code).toBe(1);
  expect(mac.out).toContain("Docker Desktop");

  writeFileSync(join(pc.dir, "os-release"), "ID=ubuntu\nID_LIKE=debian\n");
  const linux = { env: { FAKE_UNAME: "Linux", CADRE_OS_RELEASE: join(pc.dir, "os-release") } };
  const debian = await pc.install([], linux);
  expect(debian.code).toBe(1);
  expect(debian.out).toContain("curl -fsSL https://get.docker.com -o get-docker.sh");
  expect(debian.out).toContain("sudo usermod -aG docker");
  expect(debian.err).toContain("--yes");

  writeFileSync(join(pc.dir, "os-release"), "ID=fedora\n");
  const fedora = await pc.install([], linux);
  expect(fedora.code).toBe(1);
  expect(fedora.out).toContain("https://docs.docker.com/engine/install/");
  expect(pc.log).toBe("");
  expect(readdirSync(pc.home)).toEqual([]);
});

test("a docker that is stopped or forbidden is told apart", async () => {
  pc.flag("stopped");
  expect((await pc.install(["--yes"])).out).toContain("not running");
  pc.flag("forbidden");
  Bun.spawnSync(["rm", join(pc.dir, "stopped")]);
  const r = await pc.install([]);
  expect(r.out).toContain("sudo usermod -aG docker");
  expect(r.code).toBe(1);
  expect(pc.log).not.toContain("sudo");
});

test("after the installation of docker, goes on in a session that may use it", async () => {
  pc.flag("forbidden");
  pc.command("sg", `#!/bin/bash\nrm -f "$FAKE_DIR/forbidden"\n[[ "$1 $2" == "docker -c" ]] && exec /bin/bash -c "$3"\n`);
  const dir = join(pc.home, "écran mural");
  const r = await pc.install(["--yes", "--dir", dir]);
  expect(r.err).toBe("");
  expect(r.code).toBe(0);
  expect(pc.log).toMatch(/sudo usermod -aG docker julie/);
  expect(existsSync(join(dir, "compose.yml"))).toBe(true);
});

test("options that make no sense are refused", async () => {
  for (const args of [["--port", "abc"], ["--port", "99999"], ["--purge"], ["--ref", "a b"], ["--image", "x;y"], ["--dir"], ["--foo"]]) {
    expect((await pc.install(["--yes", ...args])).code).not.toBe(0);
  }
  expect(readdirSync(pc.home)).toEqual([]);
});

// --- the cadre command -------------------------------------------------------------------------------------------------

test("status and pair print JSON alone, with the documented fields and no secret", async () => {
  await setUp();
  const s = await pc.cli(["status", "--json"]);
  expect(JSON.parse(s.out)).toEqual({
    service: { state: "running", answers: true, version: "1.4.0", image: "ghcr.io/mbenaiss/cadre:latest" },
    address: pc.address,
    homeAssistant: { url: HA_ADDRESS, ok: true, error: null, version: "2026.12.1" },
    found: { rooms: 2, lights: 2, calendars: 1, sensors: 4, players: 1, scenes: 0, doors: 1 },
    features: [{ id: "metro", on: false }, { id: "football", on: true }, { id: "proxmox", on: false }, { id: "homelab", on: false }, { id: "parcels", on: false }, { id: "assistant", on: false }],
    frame: { paired: false, lastSeen: null },
    icloud: { state: "login_required", syncedAt: null },
    configProblems: [],
  });
  expect(s.code).toBe(0);
  const p = await pc.cli(["pair", "--json"]);
  expect(JSON.parse(p.out)).toEqual({ code: "042917", validMinutes: 15, address: pc.address, apk: "https://github.com/mbenaiss/cadre/releases/latest" });
  for (const r of [s, p]) for (const secret of [TOKEN, FRAME_TOKEN]) expect(r.out + r.err).not.toContain(secret);
});

test("status before the setup says what is missing, with a failure code", async () => {
  await pc.install(["--yes"]);
  const r = await pc.cli(["status", "--json"]);
  expect(r.code).toBe(1);
  expect(JSON.parse(r.out)).toMatchObject({ service: { state: "absent", answers: false }, homeAssistant: { error: "not_set" }, found: null, icloud: null });
  expect(JSON.parse((await pc.cli(["pair", "--json"])).out)).toMatchObject({ fix: "cadre restart" });
});

test("a feature turned on by a script restarts the server, and its key goes through standard input", async () => {
  await setUp();
  const key = "Kq3Yw7Zt1pXvR8sM";
  const shown = await pc.cli(["features", "on", "metro", `IDFM_PRIM_KEY=${key}`, "metro.line=C01371", "metro.quay=22097"]);
  expect(shown.code).toBe(1);
  expect(shown.err).toContain("IDFM_PRIM_KEY=-");

  const r = await pc.cli(["features", "on", "metro", "IDFM_PRIM_KEY=-", "metro.line=C01371", "metro.quay=22097", "--json"], { stdin: `${key}\n` });
  expect(r.code).toBe(0);
  expect(JSON.parse(r.out)).toEqual({ id: "metro", on: true });
  expect(pc.read(".env")).toContain(`IDFM_PRIM_KEY=${key}`);
  expect(JSON.parse(pc.read("data/config.json"))).toEqual({ metro: { line: "C01371", quay: "22097" } });
  expect(pc.log.trimEnd().split("\n").at(-1)).toContain("main.ts wait");
});

test("a port that is taken is refused before anything is written", async () => {
  const other = Bun.listen({ hostname: "127.0.0.1", port: pc.port, socket: { data() {} } });
  const r = await pc.install(["--yes"]);
  other.stop(true);
  expect(r.err).toContain("--port");
  expect(readdirSync(pc.home)).toEqual([]);
});

test("a port already taken is explained", async () => {
  await pc.install(["--yes"]);
  pc.flag("port-taken");
  const r = await pc.cli(["setup", "--ha-url", HA_ADDRESS, "--token-stdin"], { stdin: TOKEN });
  expect(r.code).toBe(1);
  expect(r.err).toContain("CADRE_PORT");
});

test("uninstall keeps the data, purge deletes it only after a yes", async () => {
  await setUp();
  expect((await pc.cli(["uninstall"])).code).toBe(1);
  expect((await pc.cli(["uninstall", "--purge"])).err).toContain("--yes");
  expect(existsSync(pc.bin)).toBe(true);
  expect(pc.log).not.toContain("compose down");

  const r = await pc.install(["--uninstall", "--yes"]);
  expect(r.code).toBe(0);
  expect(pc.log).toContain("compose down");
  expect(existsSync(pc.bin)).toBe(false);
  expect(pc.read(".env")).toContain(TOKEN);

  // The command is gone: the installer fetches it again.
  writeFileSync(join(pc.cadre, "photo-de-zoe.jpg"), "");
  expect((await pc.install(["--uninstall", "--purge", "--yes"])).code).toBe(0);
  expect(readdirSync(pc.cadre)).toEqual(["photo-de-zoe.jpg"]);
});

test("a variable exported by the shell does not replace the one of .env", async () => {
  await setUp();
  pc.command("docker", `#!/bin/bash\necho "TZ=[\${TZ-unset}] TOKEN=[\${HA_TOKEN-unset}]" >&2\nexit 1\n`);
  const r = await pc.cli(["logs", "-n", "5"], { env: { TZ: "Asia/Tokyo", HA_TOKEN: "autre" } });
  expect(r.err).not.toContain("Tokyo");
  expect(r.err).not.toContain("autre");
});
