// When a screen last talked to the server, for `cadre status`. Kept over restarts, written at most once an hour.
import { readFileSync } from "node:fs";
import { writeAtomic } from "./env.ts";

const WRITE_MS = 3600_000;

export class LastSeen {
  #at: string | null = null;
  #written = 0;
  constructor(private file: string, private now: () => number = Date.now) {
    try { const at = readFileSync(file, "utf8").trim(); if (Number.isFinite(Date.parse(at))) { this.#at = at; this.#written = Date.parse(at); } } catch { /* no screen yet */ }
  }
  get at() { return this.#at; }

  /** The command line has the same token: only a browser counts as a screen. */
  record(userAgent: string | null) {
    if (!userAgent?.startsWith("Mozilla/")) return;
    const now = this.now();
    this.#at = new Date(now).toISOString();
    if (now - this.#written < WRITE_MS) return;
    this.#written = now;
    try { writeAtomic(this.file, this.#at); } catch { /* reported at start */ }
  }
}
