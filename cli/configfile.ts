import { existsSync, readFileSync } from "node:fs";
import { check } from "../server/src/config.ts";
import { parseJson } from "../server/src/json.ts";
import { writeWhole } from "./envfile.ts";

export type Json = Record<string, unknown>;
export const isObject = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * Applies a change to the content of config.json and keeps everything else, order included. Objects are merged, any
 * other value replaces the one that was there, `undefined` removes the key (`null` is a value: it hides what was found).
 */
export function patch(base: Json, change: Json): Json {
  const out: Json = { ...base };
  for (const [key, v] of Object.entries(change)) {
    if (v === undefined) delete out[key];
    else if (isObject(v)) {
      const merged = patch(isObject(out[key]) ? out[key] : {}, v);
      // Removing `features.metro` must not leave `features: {}` behind.
      const removes = Object.keys(v).length > 0 && Object.values(v).every((x) => x === undefined);
      if (Object.keys(merged).length || !removes) out[key] = merged;
      else delete out[key];
    } else out[key] = v;
  }
  return out;
}

export function at(config: unknown, path: string[]): unknown {
  return path.reduce<unknown>((v, key) => (isObject(v) ? v[key] : undefined), config);
}

export class ConfigFile {
  constructor(readonly path: string) {}

  get exists() { return existsSync(this.path); }

  /** Throws with the line and the column when the file is not valid JSON. */
  read(): Json {
    if (!this.exists) return {};
    const text = readFileSync(this.path, "utf8");
    if (!text.trim()) return {};
    const data = parseJson(text);
    if (!isObject(data)) throw new Error("the content must be an object: { ... }");
    return data;
  }

  /** Every problem of the file, as the server would report them. */
  problems(): string[] {
    try { return check(this.read()).problems; } catch (e) { return [(e as Error).message]; }
  }

  apply(change: Json): void {
    // read() throws on a broken file: it is never replaced by a guess of what it held.
    writeWhole(this.path, `${JSON.stringify(patch(this.read(), change), null, 2)}\n`, 0o644);
  }
}
