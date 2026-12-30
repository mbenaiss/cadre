// What the house looks like: discovered from Home Assistant, then corrected by config.json.
import { readFileSync, statSync } from "node:fs";
import { writeAtomic } from "./env.ts";
import { parseJson } from "./json.ts";

export type Json = Record<string, any>;
const isObject = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);

/** Objects are merged key by key, lists and values are replaced, null removes. */
export function merge(base: unknown, over: unknown): any {
  if (over === null) return undefined;
  if (!isObject(over)) return over;
  const out: Json = isObject(base) ? { ...base } : {};
  for (const [key, v] of Object.entries(over)) {
    const merged = merge(out[key], v);
    if (merged === undefined) delete out[key]; else out[key] = merged;
  }
  return out;
}

const KINDS: Record<string, "list" | "object" | "text"> = {
  rooms: "list", calendars: "list", weather: "object", airing: "text", scenes: "list", lights: "list", allLights: "text", modes: "list",
  doors: "list", leaks: "list", smoke: "list", presence: "list", health: "object", energy: "object", purifier: "object", vacuum: "text",
  todo: "object", music: "object", voice: "object", servers: "object", metro: "object", football: "object",
  assistant: "object", parcels: "object", features: "object", homelab: "list", proxmox: "object", language: "text",
};
const kindOf = (v: unknown) => (Array.isArray(v) ? "list" : isObject(v) ? "object" : typeof v === "string" ? "text" : typeof v);

/** Keeps the keys the dashboard can read: a wrong one hides its block instead of breaking the page. */
export function check(data: unknown): { config: Json; problems: string[] } {
  if (!isObject(data)) return { config: {}, problems: ["the content must be an object: { ... }"] };
  const config: Json = {}, problems: string[] = [];
  for (const [key, v] of Object.entries(data)) {
    if (!Object.hasOwn(KINDS, key)) problems.push(`"${key}" is not a known setting, ignored`);
    else if (v !== null && kindOf(v) !== KINDS[key]) problems.push(`"${key}" must be of type ${KINDS[key]}, ignored`);
    else config[key] = v;
  }
  return { config, problems };
}

// Sections that also hold settings of the server: only these keys leave it.
const SHARED: Record<string, string[]> = {
  metro: ["badge", "label", "hideDestination"], football: ["name"], assistant: ["name", "url", "suggestions"], parcels: ["url"],
};
const PRIVATE = ["homelab", "proxmox"];

export function publicConfig(config: Json, features: Record<string, boolean>): Json {
  const out: Json = {};
  for (const [key, v] of Object.entries(config)) {
    if (PRIVATE.includes(key)) continue;
    out[key] = SHARED[key] ? Object.fromEntries(Object.entries(v).filter(([k]) => SHARED[key]!.includes(k))) : v;
  }
  return { ...out, features };
}

const REFRESH_MS = 5 * 60_000;
// Home Assistant restarts in about a minute: soon enough to be picked up, without asking at every request.
const RETRY_MS = 30_000;
const WAIT_MS = 3000;

export interface HomeOptions {
  file: string;
  stateFile: string;
  /** Reads the house; undefined while no Home Assistant is set. */
  discover?: () => Promise<Json> | undefined;
  /** What was set from the frame, between what was found and config.json. */
  chosen?: () => Json;
  now?: () => number;
}

export class HomeConfig {
  #o: HomeOptions;
  #version = "";
  #file: Json = {};
  #found: Json | null = null;
  #foundAt = -Infinity;
  #triedAt = -Infinity;
  #running: Promise<void> | null = null;
  #lastError = "";
  #merged: Json | null = null;

  constructor(options: HomeOptions) {
    this.#o = options;
    try { this.#found = JSON.parse(readFileSync(options.stateFile, "utf8")); } catch { /* first start */ }
  }

  #now() { return this.#o.now?.() ?? Date.now(); }

  #readFile() {
    let version = "none";
    try { const s = statSync(this.#o.file); version = `${s.mtimeMs}:${s.size}:${s.ino}`; } catch { /* the file is optional */ }
    if (version === this.#version) return;
    this.#version = version;
    this.#merged = null;
    if (version === "none") { this.#file = {}; return; }
    try {
      const { config, problems } = check(parseJson(readFileSync(this.#o.file, "utf8")));
      this.#file = config;
      for (const p of problems) console.warn(`${this.#o.file}: ${p}`);
    } catch (e) {
      // The previous content stays in use: a comma forgotten in an edit must not empty the screen.
      console.error(`${this.#o.file}: ${(e as Error).message}. The previous settings stay in use until it is fixed.`);
    }
  }

  /** The config as known now, server settings included. A changed file is read again. */
  current(): Json {
    this.#readFile();
    return (this.#merged ??= merge(merge(this.#found ?? {}, this.#o.chosen?.() ?? {}), this.#file));
  }

  /** What config.json says by itself. */
  written(): Json { this.#readFile(); return this.#file; }

  /** Something was set from the frame. */
  changed() { this.#merged = null; }

  /** Another Home Assistant: nothing of the previous house may stay. */
  async forget() {
    await this.#running;
    this.#found = null;
    this.#merged = null;
    this.#foundAt = this.#triedAt = -Infinity;
    this.#lastError = "";
    await this.refresh();
  }

  refresh(): Promise<void> {
    if (this.#running) return this.#running;
    const asked = this.#o.discover?.();
    if (!asked) return Promise.resolve();
    return (this.#running = this.#discover(asked).finally(() => { this.#running = null; }));
  }

  async #discover(asked: Promise<Json>) {
    this.#triedAt = this.#now();
    try {
      const found = await asked, text = JSON.stringify(found);
      if (this.#lastError || !Number.isFinite(this.#foundAt)) console.log(`Home Assistant answered, rooms found: ${(found.rooms ?? []).length}`);
      this.#foundAt = this.#now();
      this.#lastError = "";
      if (text === JSON.stringify(this.#found)) return;
      this.#found = found;
      this.#merged = null;
      try { writeAtomic(this.#o.stateFile, text); } catch { /* reported at start */ }
    } catch (e) {
      const error = (e as Error).message;
      if (error !== this.#lastError) console.warn(`Home Assistant cannot be read: ${error}. ${this.#found ? "The last known house is used." : "Trying again later."}`);
      this.#lastError = error;
    }
  }

  /** For GET /config: asks Home Assistant again when the answer is old, without making the page wait for long. */
  async fresh(): Promise<Json> {
    const now = this.#now();
    if (this.#running || (now - this.#foundAt >= REFRESH_MS && now - this.#triedAt >= RETRY_MS)) {
      const wait = this.#found ? WAIT_MS : 4 * WAIT_MS;
      await Promise.race([this.refresh(), Bun.sleep(wait)]);
    }
    return this.current();
  }
}
