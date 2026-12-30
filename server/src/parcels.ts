import { Database } from "bun:sqlite";

// Parcels tracked by another program, read from its SQLite database (parcels.db in the config, opened read-only).
// The names are French because they are the ones of the first program that filled it: they are the interface.
export const SCHEMA = `CREATE TABLE colis (
  numero TEXT,                -- tracking number
  libelle TEXT,               -- what is inside; without it, the carrier and the end of the number are shown
  transporteur TEXT,          -- carrier
  statut TEXT NOT NULL,       -- one of: À retirer, En livraison, Incident, En transit, Annoncé, En attente, Inconnu, Livré, Retourné, Expiré
  dernier_evenement TEXT,     -- last event, in words
  dernier_evenement_at TEXT,  -- its date, ISO 8601 in UTC
  livraison_prevue TEXT,      -- expected day, YYYY-MM-DD
  livre_at TEXT,              -- delivery date, ISO 8601 in UTC: shown for 12 hours after it
  archived_at TEXT            -- set to hide the parcel
)`;
const DELIVERED_SHOWN_MS = 12 * 3600_000;
const ORDER = ["À retirer", "En livraison", "Incident", "En transit", "Annoncé", "En attente", "Inconnu", "Livré"];

export interface Parcel {
  label: string; carrier: string; status: string; event: string;
  eventAt: string | null; expected: string | null; deliveredAt: string | null;
}

let db: { path: string; conn: Database } | null = null;
function opened(path: string): Database {
  if (db?.path !== path) { db?.conn.close(); db = { path, conn: new Database(path, { readonly: true }) }; }
  return db.conn;
}

export function parcels(source: Database | string, now = new Date()): Parcel[] {
  const conn = typeof source === "string" ? opened(source) : source;
  const since = new Date(now.getTime() - DELIVERED_SHOWN_MS).toISOString();
  const rows = conn.query(
    `SELECT numero, libelle, transporteur, statut, dernier_evenement, dernier_evenement_at, livraison_prevue, livre_at
       FROM colis
      WHERE archived_at IS NULL
        AND (statut NOT IN ('Livré', 'Retourné', 'Expiré') OR (statut = 'Livré' AND livre_at >= ?))`,
  ).all(since) as Record<string, string | null>[];
  const rank = (s: string) => (ORDER.includes(s) ? ORDER.indexOf(s) : ORDER.indexOf("Inconnu"));
  return rows
    .map((r) => ({
      label: r.libelle || `${r.transporteur ?? "Colis"} ${String(r.numero).slice(-4)}`,
      carrier: r.transporteur ?? "",
      status: r.statut ?? "Inconnu",
      event: r.dernier_evenement ?? "",
      eventAt: r.dernier_evenement_at,
      expected: r.livraison_prevue,
      deliveredAt: r.livre_at,
    }))
    .sort((a, b) => rank(a.status) - rank(b.status) || (a.expected ?? "9999").localeCompare(b.expected ?? "9999"));
}
