// Which parts run here, and which ones the dashboard shows.
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import type { Json } from "./config.ts";
import { DATA_DIR, env } from "./env.ts";
import { secret } from "./settings.ts";

export const OPTIONAL = ["photos", "metro", "football", "homelab", "proxmox", "assistant", "parcels"] as const;
export type Feature = (typeof OPTIONAL)[number];
// Names used by older installations.
const ALIASES: Record<string, string> = { agent: "assistant", colis: "parcels" };

/** FEATURES as a set, or null when it is not set: the features then follow the config and the keys. */
export function chosen(value = env("FEATURES")): Set<string> | null {
  return value ? new Set(value.split(",").map((f) => f.trim()).filter(Boolean).map((f) => ALIASES[f] ?? f)) : null;
}

export const teamId = (c: Json) => String(env("FOOTBALL_TEAM_ID") || c.football?.teamId || "");
export const parcelsDb = (c: Json) => { const db = env("PARCELS_DB") || c.parcels?.db; return typeof db === "string" && db ? resolve(DATA_DIR, db) : ""; };

export const assistantHere = () => !!Bun.which(env("CLAUDE_BIN") || "claude");

/** The route answers here. Being set up is another matter: metro without a key answers « no_key ». */
export function served(name: Feature, c: Json, only = chosen()): boolean {
  if (c.features?.[name] === false) return false;
  if (only) return only.has(name);
  // It can act on the house, so the presence of the `claude` command is not enough to turn it on.
  return name !== "assistant" || !!c.assistant;
}

export function features(c: Json, only = chosen()): Record<Feature, boolean> {
  const ready: Record<Feature, () => boolean> = {
    photos: () => true,
    metro: () => !!(secret("IDFM_PRIM_KEY") && c.metro?.line && c.metro?.quay),
    football: () => !!teamId(c),
    homelab: () => !!c.homelab?.length,
    proxmox: () => !!(secret("PVE_TOKEN") && c.proxmox?.hosts?.length),
    assistant: () => assistantHere(),
    parcels: () => existsSync(parcelsDb(c)),
  };
  // The assistant and the parcels can run on another server.
  const elsewhere = (name: Feature) => (name === "assistant" || name === "parcels") && !!c[name]?.url;
  return Object.fromEntries(OPTIONAL.map((name) =>
    [name, c.features?.[name] !== false && (elsewhere(name) || (served(name, c, only) && ready[name]()))])) as Record<Feature, boolean>;
}
