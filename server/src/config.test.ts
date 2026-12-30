import { afterAll, expect, spyOn, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { HomeConfig, type Json, check, merge, publicConfig } from "./config.ts";
import { features } from "./features.ts";

const dir = mkdtempSync(join(tmpdir(), "wallframe-config-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const example = await Bun.file(new URL("../../config.example.json", import.meta.url)).json();

test("lists are replaced, objects merged key by key, null removes", () => {
  const found = {
    rooms: [{ name: "Salon" }, { name: "Garage" }], vacuum: "vacuum.robot",
    weather: { entity: "weather.vincennes", place: "Vincennes", uv: "sensor.vincennes_uv" }, music: { configEntry: "01HZX3", players: [{ id: "media_player.salon" }] },
  };
  expect(merge(found, {
    rooms: [{ name: "Séjour" }], vacuum: null, weather: { place: "Bastille", uv: null }, music: { playlists: [{ name: "Dimanche matin" }] }, energy: { today: "sensor.jour", power: null },
  })).toEqual({
    rooms: [{ name: "Séjour" }], weather: { entity: "weather.vincennes", place: "Bastille" },
    music: { configEntry: "01HZX3", players: [{ id: "media_player.salon" }], playlists: [{ name: "Dimanche matin" }] }, energy: { today: "sensor.jour" },
  });
  expect(found.weather.uv).toBe("sensor.vincennes_uv");
});

test("a wrong setting is left out and named", () => {
  expect(check({ rooms: {}, vaccum: "vacuum.robot", vacuum: null, lights: [] })).toEqual({
    config: { vacuum: null, lights: [] }, problems: ['"rooms" must be of type list, ignored', '"vaccum" is not a known setting, ignored'],
  });
  expect(check([]).config).toEqual({});
});

test("the example has every setting, and the server keeps its own", () => {
  expect(check(example)).toEqual({ config: example, problems: [] });
  const shown = publicConfig(example, features(example, null));
  for (const key of ["rooms", "calendars", "weather", "airing", "scenes", "lights", "allLights", "modes", "doors", "leaks", "smoke", "presence", "health", "energy",
    "purifier", "vacuum", "todo", "music", "voice", "servers"]) expect(shown[key]).toEqual(example[key]);
  expect(shown.metro).toEqual({ badge: "1", label: "Bastille → Nation", hideDestination: "ch.teau de vincennes" });
  expect(shown.football).toEqual({ name: "Real Madrid" });
  expect(Object.keys(shown.assistant)).toEqual(["name", "url", "suggestions"]);
  expect(shown.parcels).toEqual({ url: "http://192.0.2.40:8787" });
  expect([shown.homelab, shown.proxmox]).toEqual([undefined, undefined]);
});

test("features follow the settings, FEATURES and what the owner turned off", () => {
  expect(features({}, null)).toEqual({ photos: true, metro: false, football: false, homelab: false, proxmox: false, assistant: false, parcels: false });
  const { football, homelab, parcels } = features({ football: { teamId: "86" }, homelab: [{ id: "nas" }], parcels: { url: "http://192.0.2.40:8787" }, features: { homelab: false } }, null);
  expect([football, homelab, parcels]).toEqual([true, false, true]);
  expect(features({ football: { teamId: "86" } }, new Set(["photos"]))).toMatchObject({ photos: true, football: false });
});

test("the house is read again after five minutes, and sooner when Home Assistant was away", async () => {
  const quiet = [spyOn(console, "log").mockImplementation(() => {}), spyOn(console, "warn").mockImplementation(() => {})];
  let now = 0, calls = 0, house: Json | Error = new Error("no connection");
  const home = new HomeConfig({
    file: join(dir, "config.json"), stateFile: join(dir, "discovered.json"), now: () => now,
    discover: async () => { calls++; if (house instanceof Error) throw house; return house; },
  });
  const at = async (seconds: number) => { now = seconds * 1000; return [(await home.fresh()).vacuum, calls]; };
  expect(await at(0)).toEqual([undefined, 1]);
  house = { vacuum: "vacuum.robot" };
  expect(await at(10)).toEqual([undefined, 1]);
  expect(await at(31)).toEqual(["vacuum.robot", 2]);
  house = { vacuum: "vacuum.nouveau" };
  expect(await at(200)).toEqual(["vacuum.robot", 2]);
  expect(await at(332)).toEqual(["vacuum.nouveau", 3]);
  house = new Error("still starting");
  expect(await at(700)).toEqual(["vacuum.nouveau", 4]);
  writeFileSync(join(dir, "config.json"), '{"vacuum":"vacuum.choisi"}');
  expect(await at(701)).toEqual(["vacuum.choisi", 4]);
  // Restart without Home Assistant.
  const later = new HomeConfig({ file: join(dir, "absent.json"), stateFile: join(dir, "discovered.json"), discover: async () => { throw house; } });
  expect((await later.fresh()).vacuum).toBe("vacuum.nouveau");
  quiet.forEach((s) => s.mockRestore());
});
