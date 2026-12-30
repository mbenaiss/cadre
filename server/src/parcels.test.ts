import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { SCHEMA, parcels } from "./parcels.ts";

const NOW = new Date("2026-11-14T15:00:00Z");

function parcelsDb(rows: Record<string, string | null>[]): Database {
  const db = new Database(":memory:");
  db.run(SCHEMA);
  const insert = db.prepare(`INSERT INTO colis VALUES ($numero, $libelle, $transporteur, $statut, $dernier_evenement,
    $dernier_evenement_at, $livraison_prevue, $livre_at, $archived_at)`);
  for (const r of rows) {
    insert.run({
      $numero: null, $libelle: null, $transporteur: null, $statut: "Inconnu", $dernier_evenement: null,
      $dernier_evenement_at: null, $livraison_prevue: null, $livre_at: null, $archived_at: null,
      ...Object.fromEntries(Object.entries(r).map(([k, v]) => [`$${k}`, v])),
    });
  }
  return db;
}

describe("parcels", () => {
  test("keeps parcels on their way and the ones delivered in the last 12 hours", () => {
    const db = parcelsDb([
      { numero: "6A12345678901", libelle: "Chaussures de running Asics", transporteur: "Colissimo", statut: "En transit" },
      { numero: "XS204857193FR", libelle: "Cartouches Brother", transporteur: "La Poste", statut: "Livré", livre_at: "2026-11-14T09:12:00Z" },
      { numero: "1Z999AA10123456784", libelle: "Filament PLA Bambu", transporteur: "UPS", statut: "Livré", livre_at: "2026-11-13T17:40:00Z" },
      { numero: "CB771204931FR", libelle: "Retour Zalando", transporteur: "Colissimo", statut: "Retourné" },
      { numero: "MR48201937", libelle: "Livre de Zoe", transporteur: "Mondial Relay", statut: "Expiré" },
      { numero: "DPD0915522741", libelle: "Ancienne commande", transporteur: "DPD", statut: "En transit", archived_at: "2026-11-01T10:00:00Z" },
    ]);
    expect(parcels(db, NOW).map((p) => p.label)).toEqual(["Chaussures de running Asics", "Cartouches Brother"]);
  });

  test("puts parcels waiting for pickup or out for delivery first, then by expected date", () => {
    const db = parcelsDb([
      { numero: "6A10000000001", libelle: "Coque iPhone", statut: "En transit", livraison_prevue: "2026-11-18" },
      { numero: "6A10000000002", libelle: "Gourde isotherme", statut: "En transit", livraison_prevue: "2026-11-16" },
      { numero: "MR48200000003", libelle: "Pyjama de Zoe", statut: "À retirer", dernier_evenement: "Disponible au Tabac de la Bastille" },
      { numero: "6A10000000004", libelle: "Câble USB-C", statut: "En livraison", livraison_prevue: "2026-11-14" },
      { numero: "6A10000000005", libelle: "Tapis de yoga", statut: "Statut transporteur inédit" },
    ]);
    expect(parcels(db, NOW).map((p) => [p.label, p.status])).toEqual([
      ["Pyjama de Zoe", "À retirer"],
      ["Câble USB-C", "En livraison"],
      ["Gourde isotherme", "En transit"],
      ["Coque iPhone", "En transit"],
      ["Tapis de yoga", "Statut transporteur inédit"],
    ]);
  });

  test("names an unlabelled parcel after its carrier and tracking number", () => {
    const db = parcelsDb([{ numero: "6A12345678901", transporteur: "Colissimo", statut: "Annoncé" }]);
    expect(parcels(db, NOW)[0]).toEqual({
      label: "Colissimo 8901", carrier: "Colissimo", status: "Annoncé", event: "",
      eventAt: null, expected: null, deliveredAt: null,
    });
  });
});
