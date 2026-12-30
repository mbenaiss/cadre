// Health of the services listed in the config: the card only shows up when something is down.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { STATE_DIR, env, writeAtomic } from "./env.ts";

/** A host and port that must accept a connection, or a page that must answer without a server error. */
export interface Probe { id: string; label: string; host?: string; port?: number; url?: string }
const EVERY_MS = 60_000;
const TIMEOUT_MS = 4000;

function tcp(host: string, port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), TIMEOUT_MS);
    Bun.connect({ hostname: host, port, socket: {
      open(s) { clearTimeout(timer); s.end(); resolve(true); },
      data() {},
      error() { clearTimeout(timer); resolve(false); },
      connectError() { clearTimeout(timer); resolve(false); },
    } }).catch(() => { clearTimeout(timer); resolve(false); });
  });
}

async function http(url: string): Promise<boolean> {
  // A pooled keep-alive socket left dead by a network outage made every later probe fail until restart.
  try { return (await fetch(url, { keepalive: false, signal: AbortSignal.timeout(TIMEOUT_MS) })).status < 500; } catch { return false; }
}

// Kept on disk so a restart (every deploy) does not reset how long a service has been down.
const STATE_FILE = env("HOMELAB_STATE") || join(STATE_DIR, "homelab.json");

function loadDownSince(file: string): Record<string, string> {
  try { return JSON.parse(readFileSync(file, "utf8")); } catch { return {}; }
}

export type Check = { id: string; label: string; ok: boolean; since?: string };

// One failed probe is noise; report a service as down after two in a row.
// A known outage stays reported through the first probe after a restart.
export function probeTracker(downSince: Record<string, string>, save: (d: Record<string, string>) => void) {
  const failures: Record<string, number> = {};
  return (c: { id: string; label: string }, up: boolean, now = new Date()): Check => {
    const before = downSince[c.id];
    failures[c.id] = up ? 0 : (failures[c.id] ?? 0) + 1;
    if (up) delete downSince[c.id];
    else if (failures[c.id] >= 2) downSince[c.id] ??= now.toISOString();
    if (downSince[c.id] !== before) save(downSince);
    return { id: c.id, label: c.label, ok: !downSince[c.id], since: downSince[c.id] };
  };
}

let last: Check[] = [];

/** The list is asked at every round: it can change while the server runs. */
export function startHomelab(probes: () => Probe[]) {
  const track = probeTracker(loadDownSince(STATE_FILE), (d) => {
    try { writeAtomic(STATE_FILE, JSON.stringify(d)); } catch (e) { console.error("homelab state:", (e as Error).message); }
  });
  const run = async () => {
    last = await Promise.all(probes().filter((c) => c?.id && (c.url || (c.host && c.port))).map(async (c) => track(c, c.url ? await http(c.url) : await tcp(c.host!, c.port!))));
  };
  run();
  setInterval(run, EVERY_MS);
}
export function homelab() { return { checks: last, problems: last.filter((c) => !c.ok) }; }
