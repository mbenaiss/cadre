import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { screen } from "./client.ts";
import { HA_TOKEN, HOUSE, JPEG, NEW_TOKEN, SIGN_IN_CODE, fakeHomeAssistant } from "./fake-ha.ts";
import { seal } from "../../dashboard/src/seal.js";

// Above the time a test waits for a line of the log: a timeout would also stop the server that the other tests share.
setDefaultTimeout(20_000);
const root = mkdtempSync(join(tmpdir(), "wallframe-server-")), dist = join(root, "dist");
mkdirSync(join(dist, "assets"), { recursive: true });
writeFileSync(join(dist, "index.html"), '<script type="module" crossorigin src="./assets/index-BPJkxH-9.js"></script><link rel="stylesheet" href="./assets/index-Ck2.css">');
writeFileSync(join(dist, "assets", "index-BPJkxH-9.js"), "export const jour = 'dimanche';");

/** Starts the real program, as the container does. */
async function start(name: string, env: Record<string, string>) {
  const data = join(root, name);
  mkdirSync(data, { recursive: true });
  const proc = Bun.spawn(["bun", "run", ...(env.WALLFRAME_TEST_HA ? ["--preload", new URL("./lan.ts", import.meta.url).pathname] : []), new URL("../src/index.ts", import.meta.url).pathname], {
    env: { PATH: process.env.PATH, HOME: root, PORT: "0", DATA_DIR: data, DASHBOARD_DIR: dist, ...env }, stdout: "pipe", stderr: "pipe",
  });
  let log = "";
  const read = async (stream: ReadableStream<Uint8Array>) => { for await (const part of stream) log += new TextDecoder().decode(part); };
  void read(proc.stdout);
  void read(proc.stderr);
  const until = async (re: RegExp) => { for (let i = 0; i < 100; i++) { const m = re.exec(log); if (m) return m; await Bun.sleep(50); } throw new Error(`not in the log: ${re}\n${log}`); };
  const url = `http://127.0.0.1:${(await until(/listens on port (\d+)/))[1]}`;
  const code = (await until(/enter the code (\d{6})/))[1]!;
  return { url, code, data, until, log: () => log, stop: async () => { proc.kill(); await proc.exited; } };
}
type Running = Awaited<ReturnType<typeof start>>;

const ha = fakeHomeAssistant();
let wallframe: Running, token = "";
const bodies: string[] = [];
const call = async (path: string, init: RequestInit & { bearer?: string | null } = {}, to = wallframe) => {
  const bearer = init.bearer === undefined ? token : init.bearer;
  const r = await fetch(to.url + path, { redirect: "manual", ...init, headers: { ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}), ...init.headers } });
  const text = await r.clone().text();
  bodies.push(text, JSON.stringify([...r.headers]));
  return r;
};
const pair = (code: unknown, to = wallframe) => call("/pair", { method: "POST", body: JSON.stringify({ code }), bearer: null }, to);

beforeAll(async () => { wallframe = await start("maison", { HA_URL: ha.url, HA_TOKEN }); });
afterAll(async () => { await wallframe?.stop(); ha.stop(); rmSync(root, { recursive: true, force: true }); });

test("only HA_URL and HA_TOKEN are needed: the code of the log gives a token, and the token the house", async () => {
  expect((await call("/config")).status).toBe(401);
  const wrong = await pair(wallframe.code === "123456" ? "654321" : "123456");
  expect([wrong.status, await wrong.json()]).toEqual([403, { error: "wrong_code" }]);
  const right = await pair(wallframe.code);
  expect(right.status).toBe(200);
  token = (await right.json()).token;
  expect(token).toBe(readFileSync(join(wallframe.data, "state/frame-token"), "utf8"));
  expect(statSync(join(wallframe.data, "state/frame-token")).mode & 0o777).toBe(0o600);

  const config = await (await call("/config")).json();
  expect(config.rooms).toEqual([{ name: "Salon", areas: ["salon"], temp: "sensor.air_salon_temperature", light: "light.salon" }]);
  expect(config.calendars[0]).toMatchObject({ id: "calendar.famille", name: "Famille" });
  expect(config.features).toEqual({ photos: true, metro: false, football: false, homelab: false, proxmox: false, assistant: false, parcels: false });
});

test("the page is open to everyone and names the server it comes from", async () => {
  const home = await call("/", { bearer: null });
  expect([home.status, home.headers.get("location")]).toEqual([302, "/app/index.html"]);
  const page = await (await call("/app/index.html", { bearer: null })).text();
  expect(page).toContain(`src="${wallframe.url}/app/assets/index-BPJkxH-9.js"`);
  expect(page).toContain(`href="${wallframe.url}/app/assets/index-Ck2.css"`);
  expect((await call("/app/assets/index-BPJkxH-9.js", { bearer: null })).headers.get("cache-control")).toContain("immutable");
  expect(await (await call("/health", { bearer: null })).json()).toEqual({ ok: true });
});

test("config.json is read again when it changes, and a mistake in it keeps the previous one", async () => {
  const file = join(wallframe.data, "config.json");
  writeFileSync(file, JSON.stringify({ rooms: [{ name: "Séjour", areas: ["salon"] }], football: { name: "Real Madrid", teamId: "86" }, homelab: [{ id: "nas", label: "NAS", host: "192.0.2.20", port: 443 }] }));
  const config = await (await call("/config")).json();
  expect(config.rooms).toEqual([{ name: "Séjour", areas: ["salon"] }]);
  expect(config.football).toEqual({ name: "Real Madrid" });
  expect(config.homelab).toBeUndefined();
  expect(config.features).toMatchObject({ football: true, homelab: true });

  writeFileSync(file, '{\n  "rooms": [],\n  "weather": { "entity": "weather.vincennes" "place": "Vincennes" }\n}\n');
  expect((await (await call("/config")).json()).rooms[0].name).toBe("Séjour");
  await wallframe.until(/config\.json: line 3, column 46: "," or "}" is missing before this/);
  rmSync(file);
  expect((await (await call("/config")).json()).rooms[0].name).toBe("Salon");
});

test("a new code needs the token of the frame, and replaces the previous one", async () => {
  expect((await call("/pair/new", { method: "POST", bearer: null })).status).toBe(401);
  expect((await call("/pair/new", { method: "POST", bearer: wallframe.code })).status).toBe(401);
  expect((await call("/pair/new")).status).toBe(404);
  expect((await pair(wallframe.code)).status).toBe(200);

  const fresh = await call("/pair/new", { method: "POST" });
  const { code, validMinutes } = await fresh.json();
  expect([fresh.status, validMinutes]).toEqual([200, 15]);
  expect(code).toMatch(/^\d{6}$/);
  if (code !== wallframe.code) expect((await pair(wallframe.code)).status).toBe(403);
  for (let i = 0; i < 5; i++) await pair("nope");
  const blocked = await pair(code);
  expect([blocked.status, await blocked.json()]).toEqual([429, { error: "too_many_attempts" }]);
  // Only the owner can open the door again.
  const { code: again } = await (await call("/pair/new", { method: "POST" })).json();
  expect(await (await pair(again)).json()).toEqual({ token });
});

test("calendars and speech go to Home Assistant with its own token", async () => {
  const from = "/ha/api/calendars/calendar.famille?start=2026-11-14T00%3A00%3A00Z&end=2026-11-15T00%3A00%3A00Z";
  expect((await call(from, { bearer: null })).status).toBe(401);
  expect((await call(from, { bearer: HA_TOKEN })).status).toBe(401);
  expect((await (await call(from)).json())[0].summary).toBe("Dentiste de Zoe");
  expect(ha.seen.http.at(-1)).toMatchObject({ method: "GET", path: from.slice(3), auth: `Bearer ${HA_TOKEN}` });

  // Eight seconds of speech.
  const said = await call("/ha/api/stt/stt.home_assistant_cloud", { method: "POST", body: new Uint8Array(256_000), headers: { "X-Speech-Content": "format=wav; language=fr-FR" } });
  expect(await said.json()).toEqual({ result: "success", text: "allume le salon" });
  expect(ha.seen.http.at(-1)).toMatchObject({ auth: `Bearer ${HA_TOKEN}`, speech: "format=wav; language=fr-FR", bytes: 256_000 });
});

test("a token refused by Home Assistant is not the fault of the screen", async () => {
  ha.control.token = "un-autre-jeton";
  const r = await call("/ha/api/calendars/calendar.famille");
  expect([r.status, await r.json()]).toEqual([502, { error: "home_assistant_refused" }]);
  const s = screen(wallframe.url);
  await s.next();
  s.send({ type: "auth", access_token: token });
  expect(await s.closed).toBe(1013);
  expect(s.received.join()).not.toContain("auth_invalid");
  await wallframe.until(/refuses the token of the server/);
  ha.control.token = HA_TOKEN;
});

test("pictures need no token here and never carry the one of Home Assistant", async () => {
  const cover = await call("/ha/api/media_player_proxy/media_player.salon?token=abc&cache=1f", { bearer: null });
  expect([cover.status, new Uint8Array(await cover.arrayBuffer())]).toEqual([200, JPEG]);
  expect(cover.headers.get("set-cookie")).toBeNull();
  expect(cover.headers.get("content-security-policy")).toContain("sandbox");
  expect(ha.seen.http.at(-1)).toMatchObject({ path: "/api/media_player_proxy/media_player.salon?token=abc&cache=1f", auth: null });
  // Not even the one the screen sends by mistake.
  await call("/ha/api/image/serve/4f1c/512x512");
  expect(ha.seen.http.at(-1)).toMatchObject({ path: "/api/image/serve/4f1c/512x512", auth: null });
  expect((await call("/ha/api/media_player_proxy/media_player.page")).status).toBe(502);
  expect((await call("/ha/api/media_player_proxy/media_player.redirige")).status).toBe(502);
});

test("nothing else of Home Assistant can be reached", async () => {
  const before = ha.seen.http.length;
  for (const path of ["/ha/api/states", "/ha/api/services/light/turn_on", "/ha/", "/ha/api/calendars/", "/ha/api/image/serve/..%2f..%2fstates", "/ha/api/image/serve/%2e%2e/%2e%2e/states", "/ha/auth/token"]) {
    expect([path, (await call(path)).status]).toEqual([path, 404]);
    expect([path, (await call(path, { bearer: null })).status]).toEqual([path, 401]);
  }
  expect((await call("/ha/api/calendars/calendar.famille", { method: "POST" })).status).toBe(404);
  expect(ha.seen.http.length).toBe(before);
});

test("the WebSocket is relayed both ways once the screen gave its token", async () => {
  const s = screen(wallframe.url);
  expect(await s.next()).toMatchObject({ type: "auth_required" });
  s.send({ type: "auth", access_token: token });
  expect(await s.next()).toEqual({ type: "auth_ok", ha_version: "2026.11.1" });
  s.send({ id: 1, type: "config/area_registry/list" });
  expect(await s.next()).toEqual({ id: 1, type: "result", success: true, result: HOUSE.areas });
  // The token of the server can do more than a screen may ask.
  const before = ha.seen.ws.length;
  s.send({ id: 2, type: "auth/long_lived_access_token", client_name: "Tablette", lifespan: 3650 });
  expect(await s.next()).toMatchObject({ id: 2, success: false, error: { code: "unauthorized" } });
  expect(ha.seen.ws.length).toBe(before);
  // Home Assistant restarts: the screen has to know, to connect again.
  for (const socket of ha.sockets) socket.close();
  expect(await s.closed).toBe(1013);
  bodies.push(s.received.map(String).join());
  expect(ha.seen.ws.join()).not.toContain(token);
});

test("a screen that leaves closes its connection to Home Assistant", async () => {
  const before = ha.sockets.size, s = screen(wallframe.url);
  await s.next();
  s.send({ type: "auth", access_token: token });
  await s.next();
  expect(ha.sockets.size).toBe(before + 1);
  s.close();
  for (let i = 0; i < 40 && ha.sockets.size > before; i++) await Bun.sleep(25);
  expect(ha.sockets.size).toBe(before);
});

test("a wrong token, or anything before the token, never reaches Home Assistant", async () => {
  const before = ha.seen.ws.length;
  for (const first of [{ type: "auth", access_token: "mauvais" }, { type: "auth", access_token: HA_TOKEN }, { type: "auth" }, { id: 1, type: "get_states" }, null]) {
    const s = screen(wallframe.url);
    await s.next();
    s.send(first);
    expect(await s.next()).toMatchObject({ type: "auth_invalid" });
    expect(await s.closed).toBe(1008);
  }
  expect(ha.seen.ws.length).toBe(before);
});

test("without Home Assistant the last known house is still there after a restart", async () => {
  const gone = fakeHomeAssistant();
  const first = await start("panne", { HA_URL: gone.url, HA_TOKEN, WALLFRAME_FRAME_TOKEN: "jeton-du-cadre" });
  expect((await (await call("/config", { bearer: "jeton-du-cadre" }, first)).json()).rooms).toHaveLength(1);
  await first.stop();
  gone.stop();
  const second = await start("panne", { HA_URL: gone.url, HA_TOKEN, WALLFRAME_FRAME_TOKEN: "jeton-du-cadre" });
  expect((await (await call("/config", { bearer: "jeton-du-cadre" }, second)).json()).rooms).toHaveLength(1);
  await second.until(/The last known house is used/);
  expect(existsSync(join(second.data, "state/frame-token"))).toBe(false);
  await second.stop();
  bodies.push(first.log(), second.log());
});

test("half of a Home Assistant is said, and FEATURES is followed", async () => {
  const bare = await start("vide", { FEATURES: "dashboard, colis", HA_URL: "http://192.0.2.10:8123", HA_TOKEN: "", WALLFRAME_FRAME_TOKEN: "jeton-du-cadre", WALLFRAME_ORIGIN: "http://192.0.2.10:8123" });
  await bare.until(/HA_URL and HA_TOKEN go together/);
  const r = await call("/config", { bearer: "jeton-du-cadre" }, bare);
  expect((await r.json()).features.photos).toBe(false);
  expect(r.headers.get("access-control-allow-origin")).toBe("http://192.0.2.10:8123");
  for (const path of ["/colis", "/parcels"]) expect(await (await call(path, { bearer: "jeton-du-cadre" }, bare)).json()).toEqual({ error: "no_db" });
  for (const path of ["/photos", "/icloud/state", "/ha/api/websocket"]) expect((await call(path, { bearer: "jeton-du-cadre" }, bare)).status).toBe(404);
  await bare.stop();
});

// --- set from the frame -----------------------------------------------------------------------------------------------

const FRAME = "jeton-du-cadre-du-salon";
const post = async (to: Running, path: string, body: unknown) => { const r = await call(path, { method: "POST", bearer: FRAME, body: JSON.stringify(body) }, to); return [r.status, await r.json()] as [number, any]; };
const read = async (to: Running, path: string) => (await call(path, { bearer: FRAME }, to)).json();
const sealed = async (to: Running, text: string) => seal((await read(to, "/setup/key")).key, text);

test("a new server is set up from the screen: sign-in, language, features, and all of it survives a restart", async () => {
  const house = fakeHomeAssistant();
  const env = { WALLFRAME_FRAME_TOKEN: FRAME, WALLFRAME_TEST_HA: house.url }, address = "http://192.0.2.10:8123";
  let frame = await start("neuf", env);
  expect(await read(frame, "/config")).toMatchObject({ setup: true, features: { metro: false } });
  expect((await call("/setup", { bearer: null }, frame)).status).toBe(401);
  expect(await read(frame, "/setup")).toMatchObject({ language: null, home: { url: "", ready: false, locked: false }, features: { football: { on: false, locked: false } } });
  expect(await post(frame, "/setup/home/check", { url: "localhost:8123" })).toEqual([400, { error: "this_machine" }]);

  const [, { page }] = await post(frame, "/setup/home/sign-in", { url: address });
  const asked = new URL(page), back = new URL(asked.searchParams.get("redirect_uri")!);
  expect([asked.origin + asked.pathname, asked.searchParams.get("client_id"), back.href]).toEqual([`${address}/auth/authorize`, `${frame.url}/`, `${frame.url}/setup/home/back`]);
  const comeBack = async (query: Record<string, string>) => (await call(`${back.pathname}?${new URLSearchParams(query)}`, { bearer: null }, frame)).headers.get("location");
  // Someone else's code, sent by a link, must not connect the frame to another house.
  expect(await comeBack({ code: SIGN_IN_CODE, state: "devine" })).toBe("/app/index.html#setup=sign_in_expired");
  expect(await comeBack({ code: SIGN_IN_CODE, state: asked.searchParams.get("state")! })).toBe("/app/index.html#setup=done");
  expect(await comeBack({ code: SIGN_IN_CODE, state: asked.searchParams.get("state")! })).toBe("/app/index.html#setup=sign_in_expired");
  expect(house.control.revoked).toEqual(["renouvellement"]);
  const config = await read(frame, "/config");
  expect([config.setup, config.rooms[0].name]).toEqual([undefined, "Salon"]);

  expect((await post(frame, "/setup/language", { language: "fr" }))[1].language).toBe("fr");
  const [, after] = await post(frame, "/setup/feature", { id: "football", on: true, values: { teamId: "86", name: "Real Madrid" } });
  expect(after.features.football).toEqual({ on: true, locked: false, values: { name: "Real Madrid" } });
  expect((await post(frame, "/setup/feature", { id: "homelab", on: true, values: { list: [{ label: "NAS", target: "192.0.2.20:5000" }] } }))[1].features.homelab.values.list).toEqual([{ label: "NAS", target: "192.0.2.20:5000" }]);
  expect(await post(frame, "/setup/feature", { id: "homelab", on: true, values: { list: [{ label: "NAS", target: "192.0.2.20" }] } })).toEqual([400, { error: "bad_target" }]);
  // Turned off, then on again without typing anything.
  expect((await post(frame, "/setup/feature", { id: "football", on: false }))[1].features.football).toMatchObject({ on: false, values: { name: "Real Madrid" } });
  expect((await post(frame, "/setup/feature", { id: "football", on: true }))[1].features.football.on).toBe(true);
  expect(await post(frame, "/setup/feature", { id: "metro", on: true })).toEqual([400, { error: "bad_value" }]);

  const file = join(frame.data, "state/settings.json");
  expect(statSync(file).mode & 0o777).toBe(0o600);
  expect(readFileSync(file, "utf8")).toContain(NEW_TOKEN);
  await frame.stop();
  bodies.push(frame.log());
  frame = await start("neuf", env);
  expect(await read(frame, "/config")).toMatchObject({ language: "fr", football: { name: "Real Madrid" }, features: { football: true, homelab: true } });

  // A token typed by hand, and a refused one that changes nothing.
  expect(await post(frame, "/setup/home/token", { url: address, sealed: await sealed(frame, "eyJ-incomplet") })).toEqual([400, { error: "wrong_token" }]);
  expect((await post(frame, "/setup/home/token", { url: address, sealed: await sealed(frame, HA_TOKEN) }))[1].home).toEqual({ url: address, ready: true, locked: false });
  expect(await post(frame, "/setup/home/token", { url: address, sealed: { key: "", box: "" } })).toEqual([400, { error: "bad_seal" }]);

  // What is written by hand on the server wins, and says so.
  writeFileSync(join(frame.data, "config.json"), JSON.stringify({ football: { teamId: "160", name: "Paris" } }));
  expect((await read(frame, "/setup")).features.football).toEqual({ on: true, locked: true, values: { name: "Paris" } });
  expect(await post(frame, "/setup/feature", { id: "football", on: false })).toEqual([409, { error: "locked" }]);
  await frame.stop();
  house.stop();
  bodies.push(frame.log());
});

test("a stored Proxmox token is not sent to an address typed later", async () => {
  const frame = await start("proxmox", { WALLFRAME_FRAME_TOKEN: FRAME });
  expect(await post(frame, "/setup/feature", { id: "proxmox", on: true, values: { hosts: "192.0.2.66" } })).toEqual([400, { error: "token_needed" }]);
  expect(await post(frame, "/setup/feature", { id: "proxmox", on: true, values: { hosts: "192.0.2.20" }, sealed: await sealed(frame, "mot-de-passe") })).toEqual([400, { error: "bad_proxmox_token" }]);
  await frame.stop();
});

test("the settings of the environment are shown, and cannot be changed from the screen", async () => {
  const r = await call("/setup");
  expect((await r.json()).home).toEqual({ url: ha.url, ready: true, locked: true });
  expect((await call("/setup/home/sign-in", { method: "POST", body: JSON.stringify({ url: "http://192.0.2.66:8123" }) })).status).toBe(409);
  expect((await call("/config").then((x) => x.json())).setup).toBeUndefined();
});

// Last: it reads what all the others received.
test("HA_TOKEN is in no answer, no message and no log", () => {
  expect(bodies.length).toBeGreaterThan(50);
  expect(bodies.join("\n")).not.toContain(HA_TOKEN);
  expect(bodies.join("\n")).not.toContain(NEW_TOKEN);
  expect(wallframe.log()).not.toContain(HA_TOKEN);
  expect(wallframe.log()).not.toContain(token);
});
