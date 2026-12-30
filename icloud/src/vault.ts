// The iCloud session opens the whole Apple account, so it is only stored encrypted, with a key that
// lives on the frame. The server disk and its backups are useless without it. After a restart the
// frame hands the key over again (POST /unlock).
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { SavedSession } from "./session";

export class Vault {
  #key: Buffer | null = null;
  constructor(private dir: string) {}

  get #file() { return join(this.dir, "session.enc"); }
  get locked() { return !this.#key && existsSync(this.#file); }
  get sealed() { return !!this.#key; }

  setKey(key: string): boolean {
    const k = Buffer.from(String(key ?? ""), "base64");
    if (k.length !== 32) return false;
    if (existsSync(this.#file) && !this.#read(k)) return false;
    this.#key = k;
    return true;
  }

  /** A sign-in replaces whatever session was there, with the key of the device that signs in. */
  replaceKey(key: string): boolean {
    const k = Buffer.from(String(key ?? ""), "base64");
    if (k.length !== 32) return false;
    this.#key = k;
    return true;
  }

  load(): SavedSession | null {
    return this.#key && existsSync(this.#file) ? this.#read(this.#key) : null;
  }

  /** Without a key nothing is written: the session then stays in memory only. */
  save(session: SavedSession) {
    if (!this.#key) return;
    const iv = randomBytes(12);
    const c = createCipheriv("aes-256-gcm", this.#key, iv);
    const data = Buffer.concat([iv, c.update(JSON.stringify(session)), c.final(), c.getAuthTag()]);
    writeFileSync(this.#file + ".tmp", data, { mode: 0o600 });
    renameSync(this.#file + ".tmp", this.#file);
  }

  #read(key: Buffer): SavedSession | null {
    try {
      const data = readFileSync(this.#file);
      const d = createDecipheriv("aes-256-gcm", key, data.subarray(0, 12));
      d.setAuthTag(data.subarray(-16));
      return JSON.parse(Buffer.concat([d.update(data.subarray(12, -16)), d.final()]).toString("utf8"));
    } catch {
      return null;
    }
  }
}
