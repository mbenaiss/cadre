import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ConfigFile, patch } from "../configfile.ts";
import { EnvFile, parseEnv, setEnv, unsupportedValue } from "../envfile.ts";
import { type Feature, changeFrom, features, isOn, readChecks, turnOff, turnOn } from "../features.ts";
import { language } from "../lang.ts";
import { fit } from "../tui.ts";
import { TOKEN } from "./fakes.ts";

let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "cadre-files-")); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe(".env", () => {
  test("keeps the comments, the order and the other values", () => {
    const text = "# Maison Martin\nHA_URL=http://192.0.2.10:8123\n\n# IDFM_PRIM_KEY=\nTZ=Europe/Paris # heure de Paris\n";
    expect(setEnv(text, { HA_TOKEN: TOKEN, IDFM_PRIM_KEY: "Kq3Yw7Zt", TZ: "Europe/Brussels" })).toBe(
      `# Maison Martin\nHA_URL=http://192.0.2.10:8123\n\nIDFM_PRIM_KEY=Kq3Yw7Zt\nTZ=Europe/Brussels\nHA_TOKEN=${TOKEN}\n`);
  });

  test("reads what Compose reads", () => {
    expect(parseEnv(`A=un\nexport B = "deux mots" # note\nC='#3'\nD=\nE=x#y\nF=z # note\nA=dernier\r\n#G=non`)).toEqual({ A: "dernier", B: "deux mots", C: "#3", D: "", E: "x#y", F: "z" });
  });

  test("a key does not match a longer one", () => {
    expect(setEnv("CADRE_HA_URL=a\n", { HA_URL: "b" })).toBe("CADRE_HA_URL=a\nHA_URL=b\n");
  });

  test("refuses what Compose would read differently", () => {
    for (const bad of ["a$b", 'a"b', "a\\b", "a\nb"]) expect(unsupportedValue(bad)).toBeString();
    expect(() => setEnv("", { HA_TOKEN: "jeton$1" })).toThrow("HA_TOKEN");
    expect(unsupportedValue("cadre@pve!mur=6f1c0b7e-2f4d-4a55-9d0e-0b8f3c1a7e21")).toBeUndefined();
  });

  test("is written whole and readable by its owner only", () => {
    const path = join(dir, ".env");
    writeFileSync(path, "TZ=Europe/Paris\n", { mode: 0o644 });
    new EnvFile(path).set({ HA_TOKEN: TOKEN });
    expect(statSync(path).mode & 0o777).toBe(0o600);
    expect(readdirSync(dir)).toEqual([".env"]);
  });
});

describe("config.json", () => {
  const before = { metro: { line: "C01371", stations: ["Bastille"] }, vacuum: null, rooms: [{ name: "Salon" }], features: { photos: true } };

  test("a change keeps everything else, null and order included", () => {
    const after = patch(before, { metro: { quay: "22097", stations: undefined }, football: { teamId: "86" }, features: { metro: false } });
    expect(after).toEqual({ metro: { line: "C01371", quay: "22097" }, vacuum: null, rooms: [{ name: "Salon" }], features: { photos: true, metro: false }, football: { teamId: "86" } });
    expect(Object.keys(after)).toEqual(["metro", "vacuum", "rooms", "features", "football"]);
    expect(before.metro.stations).toEqual(["Bastille"]);
  });

  test("removing the last key of an object removes the object, an empty one can be added", () => {
    expect(patch({ features: { metro: false } }, { features: { metro: undefined } })).toEqual({});
    expect(patch({}, { features: { metro: undefined }, assistant: {} })).toEqual({ assistant: {} });
  });

  test("a broken file is reported with its line, and never replaced", () => {
    const path = join(dir, "config.json"), file = new ConfigFile(path), text = '{\n  "vacuum": "vacuum.salon",\n}';
    writeFileSync(path, text);
    expect(file.problems()[0]).toContain("line 2");
    expect(() => file.apply({ football: { teamId: "86" } })).toThrow("line 2");
    expect(readFileSync(path, "utf8")).toBe(text);
    writeFileSync(path, '{"meteo":{},"rooms":{}}');
    expect(file.problems()).toHaveLength(2);
  });
});

describe("features", () => {
  const f = (id: string): Feature => features().find((x) => x.id === id)!;
  const files = () => ({ env: new EnvFile(join(dir, ".env")), config: new ConfigFile(join(dir, "config.json")) });
  const never = () => { throw new Error("no secret was expected"); };

  test("turned off and on again, the settings are still there", () => {
    const { env, config } = files();
    turnOn(f("football"), changeFrom(f("football"), {}, {}, ["football.teamId=86", "football.name=Real Madrid"], never), env, config);
    expect(isOn(f("football"), env.read(), config.read())).toBe(true);
    turnOff(f("football"), config);
    expect(isOn(f("football"), env.read(), config.read())).toBe(false);
    turnOn(f("football"), {}, env, config);
    expect(config.read()).toEqual({ football: { teamId: "86", name: "Real Madrid" } });
  });

  test("a secret is refused in clear and checked", () => {
    const hosts = "proxmox.hosts=192.0.2.21, pve.example.org:443", uuid = "6f1c0b7e-2f4d-4a55-9d0e-0b8f3c1a7e21";
    expect(() => changeFrom(f("proxmox"), {}, {}, [`PVE_TOKEN=cadre@pve!mur=${uuid}`, hosts], never)).toThrow("PVE_TOKEN=-");
    expect(() => changeFrom(f("proxmox"), {}, {}, ["PVE_TOKEN=-", hosts], () => "cadre@pve")).toThrow("PVE_TOKEN");
    expect(changeFrom(f("proxmox"), {}, {}, ["PVE_TOKEN=-", hosts], () => `cadre@pve!mur=${uuid}`)).toEqual({
      env: { PVE_TOKEN: `cadre@pve!mur=${uuid}` }, config: { proxmox: { hosts: ["192.0.2.21", "pve.example.org:443"] } } });
  });

  test("unknown and missing values are named", () => {
    expect(() => changeFrom(f("football"), {}, {}, ["team=86"], never)).toThrow("team");
    expect(() => changeFrom(f("football"), {}, {}, [], never)).toThrow("football.teamId");
    expect(() => changeFrom(f("parcels"), {}, {}, [], never)).toThrow("parcels.db");
    expect(() => changeFrom(f("parcels"), {}, {}, ["parcels.db=absent.db"], never)).toThrow("does not exist");
  });

  test("checks keep the id that their history depends on", () => {
    const before = [{ id: "serveur-1", label: "NAS", host: "192.0.2.20", port: 443 }];
    expect(readChecks("NAS=192.0.2.20:5000, Site=https://example.org/a?b=c, Site=192.0.2.21:80", before)).toEqual([
      { id: "serveur-1", label: "NAS", host: "192.0.2.20", port: 5000 }, { id: "site", label: "Site", url: "https://example.org/a?b=c" }, { id: "site-2", label: "Site", host: "192.0.2.21", port: 80 }]);
    for (const bad of ["NAS", "NAS=192.0.2.20", "NAS=192.0.2.20:99999", ""]) expect(() => readChecks(bad)).toThrow();
  });

  test("a FEATURES list written by hand gets the new one", () => {
    const { env, config } = files();
    env.set({ FEATURES: "dashboard,photos,colis" });
    turnOn(f("football"), { config: { football: { teamId: "86" } } }, env, config);
    expect(env.read().FEATURES).toBe("dashboard,photos,colis,football");
  });
});

test("the language follows the terminal", () => {
  expect(language({ LANG: "fr_FR.UTF-8" })).toBe("fr");
  expect(language({ LANG: "de_DE.UTF-8" })).toBe("en");
  expect(language({ LANG: "fr_FR.UTF-8", LC_ALL: "C" })).toBe("en");
  expect(language({ LANG: "en_US.UTF-8", CADRE_LANGUAGE: "fr" })).toBe("fr");
  expect(language({})).toBe("en");
});

test("a line is cut to the terminal without losing its colors", () => {
  expect(fit("\x1b[36mSalon\x1b[0m et chambre", 8)).toBe("\x1b[36mSalon\x1b[0m et");
});
