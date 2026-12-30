import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Computer } from "./fakes.ts";

let pc: Computer;
beforeEach(() => { pc = new Computer(); });
afterEach(() => pc.dispose());

const install = async () => { const r = await pc.install(); expect([r.err, r.code]).toEqual(["", 0]); return r; };

test("the dry run says where and writes nothing", async () => {
  const r = await pc.install(["--dry-run"]);
  expect(r.code).toBe(0);
  expect(r.out).toContain(pc.wallframe);
  expect(readdirSync(pc.home)).toEqual([]);
  expect(pc.log).not.toMatch(/pull|up|run/);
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
  expect(statSync(join(pc.wallframe, ".env")).mode & 0o777).toBe(0o600);
  expect(pc.read(".env")).toContain(`WALLFRAME_PORT=${pc.port}`);
  expect(pc.read(".env")).toContain(`WALLFRAME_USER=${process.getuid!()}:${process.getgid!()}`);
  expect(existsSync(join(pc.wallframe, "data"))).toBe(true);
  expect(statSync(pc.bin).mode & 0o111).toBe(0o111);
  expect(r.out).toContain(".zshrc");
  expect((await pc.cli(["--help"])).out).toContain("wallframe pair");
});

test("works when it is piped, and speaks French", async () => {
  const text = await Bun.file(join(pc.source(), "install.sh")).text();
  const r = await pc.run("/dev/stdin", ["--yes"], { stdin: text, env: { LANG: "fr_FR.UTF-8" } });
  expect(r.code).toBe(0);
  expect(r.out).toContain("Sur l'écran");
  expect(existsSync(pc.bin)).toBe(true);
});

test("the installation asks nothing, and ends with what to type on the screen", async () => {
  const r = await install();
  expect(r.out).toContain(pc.address);
  expect(r.out).toContain("042 917");
  // Short enough to be read at a glance.
  expect(r.out.trim().split("\n").length).toBeLessThan(18);
  expect(pc.log).toContain("compose up -d");
});

test("a second run updates and keeps the settings and the folder", async () => {
  const elsewhere = join(pc.home, "écran mural");
  expect((await pc.install(["--yes", "--dir", elsewhere, "--image", "registry.example.org/wallframe:beta"])).code).toBe(0);
  delete pc.env.WALLFRAME_INSTALL_PORT;
  const env = join(elsewhere, ".env");
  writeFileSync(env, `# ma maison\n${await Bun.file(env).text()}IDFM_PRIM_KEY=Kq3Yw7Zt1pXvR8sM\n`);
  writeFileSync(join(elsewhere, "data/config.json"), `{"football":{"teamId":"86"}}`);
  const before = await Bun.file(env).text();
  writeFileSync(join(pc.source(), "compose.yml"), "services:\n  wallframe:\n    image: ghcr.io/mbenaiss/wallframe:latest\n    env_file: .env\n    restart: always\n");
  const r = await pc.install(["--yes"]);
  expect(r.err).toBe("");
  expect(r.code).toBe(0);
  expect(await Bun.file(env).text()).toBe(before);
  expect(await Bun.file(join(elsewhere, "data/config.json")).text()).toBe(`{"football":{"teamId":"86"}}`);
  expect(await Bun.file(join(elsewhere, "compose.yml")).text()).toContain("restart: always");
  expect(existsSync(join(elsewhere, "compose.yml.bak"))).toBe(true);
  expect(existsSync(pc.wallframe)).toBe(false);
  expect(pc.log).toContain("up -d --force-recreate");
  expect(r.out).not.toContain("042 917");
  // The update of the command itself takes the same way.
  expect((await pc.cli(["update"])).code).toBe(0);
  expect(await Bun.file(env).text()).toBe(before);
});

test("an image built on this machine is used when it cannot be downloaded", async () => {
  pc.flag("no-registry");
  const r = await pc.install(["--yes", "--image", "wallframe:local"]);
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
  const linux = { env: { FAKE_UNAME: "Linux", WALLFRAME_OS_RELEASE: join(pc.dir, "os-release") } };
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
  for (const args of [["--port", "abc"], ["--port", "99999"], ["--uninstall"], ["--ref", "a b"], ["--image", "x;y"], ["--dir"], ["--foo"]]) {
    expect((await pc.install(["--yes", ...args])).code).not.toBe(0);
  }
  expect(readdirSync(pc.home)).toEqual([]);
});

// --- the wallframe command ---------------------------------------------------------------------------------------------

test("alone, it says where the frame is and what it can do, in both languages", async () => {
  await install();
  const en = await pc.cli(), fr = await pc.cli([], { env: { LANG: "fr_FR.UTF-8" } });
  expect([en.code, en.err]).toEqual([0, ""]);
  expect(en.out).toStartWith(`Wallframe 1.4.0  ${pc.address}\n`);
  expect(en.out).toContain("connect a screen");
  expect(fr.out).toContain("connecter un écran");
  expect((await pc.cli(["features"])).code).toBe(2);
});

test("pair gives a new code, and says when the server is stopped", async () => {
  await install();
  const r = await pc.cli(["pair"]);
  expect(r.out).toContain(pc.address);
  expect(r.out).toContain("042 917");
  rmSync(join(pc.dir, "state"));
  const stopped = await pc.cli(["pair"]);
  expect([stopped.code, stopped.out]).toEqual([1, ""]);
  expect(stopped.err).toContain("wallframe restart");
  expect((await pc.cli()).out).toContain("Wallframe is stopped");
});

test("a server that starts and dies shows its log", async () => {
  await install();
  pc.flag("broken");
  const r = await pc.cli(["restart"]);
  expect(r.code).toBe(1);
  expect(r.err).toContain("Wallframe listens on port");
});

test("a port that is taken is refused before anything is written", async () => {
  const other = Bun.listen({ hostname: "127.0.0.1", port: pc.port, socket: { data() {} } });
  const r = await pc.install(["--yes"]);
  other.stop(true);
  expect(r.err).toContain("--port");
  expect(readdirSync(pc.home)).toEqual([]);
});

test("a port already taken is explained", async () => {
  pc.flag("port-taken");
  const r = await pc.install();
  expect(r.code).toBe(1);
  expect(r.err).toContain("WALLFRAME_PORT");
});

test("uninstall keeps the data, purge deletes it only after a yes", async () => {
  await install();
  expect((await pc.cli(["uninstall"])).code).toBe(1);
  expect((await pc.cli(["uninstall", "--purge"])).err).toContain("--yes");
  expect(existsSync(pc.bin)).toBe(true);
  expect(pc.log).not.toContain("compose down");

  expect((await pc.cli(["uninstall", "--yes"])).code).toBe(0);
  expect(pc.log).toContain("compose down");
  expect(existsSync(pc.bin)).toBe(false);
  expect(existsSync(join(pc.wallframe, "data"))).toBe(true);

  await install();
  writeFileSync(join(pc.wallframe, "photo-de-zoe.jpg"), "");
  expect((await pc.cli(["uninstall", "--purge", "--yes"])).code).toBe(0);
  expect(readdirSync(pc.wallframe)).toEqual(["photo-de-zoe.jpg"]);
});

test("a variable exported by the shell does not replace the one of .env", async () => {
  await install();
  pc.command("docker", `#!/bin/bash\necho "TZ=[\${TZ-unset}] TOKEN=[\${HA_TOKEN-unset}]" >&2\nexit 1\n`);
  const r = await pc.cli(["logs"], { env: { TZ: "Asia/Tokyo", HA_TOKEN: "autre" } });
  expect(r.err).not.toContain("Tokyo");
  expect(r.err).not.toContain("autre");
});
