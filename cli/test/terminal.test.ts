import { afterEach, beforeEach, expect, test } from "bun:test";
import { join } from "node:path";
import { Computer, FRAME_TOKEN, TOKEN, fakeCadre, fakeHomeAssistant } from "./fakes.ts";

let ha: ReturnType<typeof fakeHomeAssistant>, cadre: ReturnType<typeof fakeCadre>, pc: Computer;
beforeEach(() => { ha = fakeHomeAssistant(); cadre = fakeCadre(); pc = new Computer({ ha: ha.port, cadre: cadre.port }); });
afterEach(() => { ha.stop(true); cadre.stop(true); pc.dispose(); });

const ENTER = "\r", ESC = "\x1b", DOWN = "\x1b[B";

/** Types answers in a real terminal, each one once its question is on the screen. */
async function talk(command: string[], answers: [question: string, keys: string][]) {
  let screen = "", from = 0;
  const p = Bun.spawn(command, { env: pc.env, cwd: pc.dir, terminal: { cols: 90, rows: 40, data: (_t, bytes) => { screen += new TextDecoder().decode(bytes); } } });
  for (const [question, keys] of answers) {
    const end = Date.now() + 10_000;
    while (!screen.slice(from).includes(question)) {
      if (Date.now() > end) { p.kill(); throw new Error(`never asked: ${question}\n${screen}`); }
      await Bun.sleep(20);
    }
    from = screen.indexOf(question, from) + question.length;
    p.terminal!.write(keys);
  }
  const code = await p.exited;
  if (process.env.SHOW) console.log(screen);
  return { screen, code };
}

test("from the install command to the code, without the token ever on the screen", async () => {
  const { screen, code } = await talk(["/bin/bash", join(pc.source(), "install.sh")], [
    ["Go ahead?", ENTER],
    ["Address of Home Assistant", ENTER],
    ["Token", "eyJhbGciOiJIUzI1NiJ9.incomplet" + ENTER],
    ["refuses this token", TOKEN + ENTER],
  ]);
  expect(code).toBe(0);
  for (const text of ["Found on your network: homeassistant.local, at 192.0.2.10", "/profile/security", "Maison Martin", "Salon, Chambre de Zoe", pc.address, "042 917", "releases/latest"]) expect(screen).toContain(text);
  expect(screen).not.toContain(TOKEN.slice(0, 40));
  expect(screen).not.toContain(FRAME_TOKEN);
  expect(pc.log).not.toContain(TOKEN);
  expect(pc.log).toContain("run --rm -it");
  expect(pc.read(".env")).toContain(`HA_TOKEN=${TOKEN}\n`);
}, 30_000);

test("run again, Enter keeps the present values", async () => {
  await pc.install(["--yes"]);
  await pc.cli(["setup", "--ha-url", "http://192.0.2.10:8123", "--token-stdin"], { stdin: TOKEN });
  const before = pc.read(".env");
  const { screen, code } = await talk(["/bin/bash", pc.bin, "setup"], [["Address of Home Assistant", ENTER], ["Enter keeps the current value", ENTER]]);
  expect(code).toBe(0);
  expect(screen).toContain("042 917");
  expect(pc.read(".env")).toBe(before);
}, 30_000);

test("Esc on the first question leaves everything as it was", async () => {
  await pc.install(["--yes"]);
  const before = pc.read(".env");
  const { code } = await talk(["/bin/bash", pc.bin, "setup"], [["Address of Home Assistant", ESC]]);
  expect(code).toBe(1);
  expect(pc.read(".env")).toBe(before);
  expect(pc.log).not.toContain("compose up");
}, 30_000);

test("the menu shows the status, then hands the restart to the host and comes back", async () => {
  await pc.install(["--yes"]);
  await pc.cli(["setup", "--ha-url", "http://192.0.2.10:8123", "--token-stdin"], { stdin: TOKEN });
  const { screen, code } = await talk(["/bin/bash", pc.bin], [
    ["Leave", ENTER], ["iCloud", ""], ["Leave", DOWN.repeat(5) + ENTER], ["The server answers", ""], ["Leave", ESC]]);
  expect(code).toBe(0);
  expect(screen).toContain("Football team");
  expect(pc.log).toContain("up -d --force-recreate");
}, 30_000);

test("a feature is turned on from its list", async () => {
  await pc.install(["--yes"]);
  await pc.cli(["setup", "--ha-url", "http://192.0.2.10:8123", "--token-stdin"], { stdin: TOKEN });
  const { code } = await talk(["/bin/bash", pc.bin, "features"], [
    ["Optional features", DOWN.repeat(3) + ENTER], ["What to watch", "NAS=192.0.2.20:5000" + ENTER], ["Apply and leave", DOWN.repeat(6) + ENTER], ["The server answers", ""]]);
  expect(code).toBe(0);
  expect(JSON.parse(pc.read("data/config.json"))).toEqual({ homelab: [{ id: "nas", label: "NAS", host: "192.0.2.20", port: 5000 }] });
}, 30_000);

test("a secret is not typed where it would show", async () => {
  await pc.install(["--yes"]);
  const { screen, code } = await talk(["/bin/bash", pc.bin, "setup", "--ha-url", "http://192.0.2.10:8123", "--token-stdin"], []);
  expect(code).toBe(1);
  expect(screen).toContain("standard input");
  expect(pc.log).not.toContain("docker run");
});
