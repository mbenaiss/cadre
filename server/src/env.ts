import { accessSync, constants, mkdirSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** An empty variable counts as missing: Compose and .env files write `KEY=` for one that is not set. */
export const env = (name: string) => process.env[name]?.trim() ?? "";

export const DATA_DIR = env("DATA_DIR") || "/data";
export const STATE_DIR = join(DATA_DIR, "state");

export function writeAtomic(file: string, data: string) {
  writeFileSync(`${file}.tmp`, data, { mode: 0o600 });
  renameSync(`${file}.tmp`, file);
}

/** Says what to do when the folder cannot be written: the container has no right over a folder of another user. */
export function prepareData(): boolean {
  try {
    for (const name of ["state", "icloud", "photos"]) {
      const dir = join(DATA_DIR, name);
      mkdirSync(dir, { recursive: true, mode: 0o700 });
      accessSync(dir, constants.W_OK);
    }
    return true;
  } catch (e) {
    const user = `${process.getuid?.() ?? 0}:${process.getgid?.() ?? 0}`;
    console.error(`${DATA_DIR} cannot be written (${(e as Error).message}). Nothing will be kept after a restart, pairing included. ` +
      `Give the folder to the user of the server: sudo chown -R ${user} <folder>, or set WALLFRAME_USER in .env to the owner of the folder.`);
    return false;
  }
}

/** The address without its path: `http://ha:8123/lovelace` copied from a browser works too. */
export function homeAssistantUrl(value = env("HA_URL")): string {
  if (!value) return "";
  try {
    const url = new URL(value);
    if (/^https?:$/.test(url.protocol)) return url.origin;
  } catch { /* reported below */ }
  console.error("HA_URL is not valid: it should look like http://192.0.2.10:8123");
  return "";
}
