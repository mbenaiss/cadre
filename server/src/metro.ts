// Real-time departures of one platform of the Paris region, from IDFM PRIM stop-monitoring (SIRI Lite).
import { language, tr } from "./lang.ts";
import { secret } from "./settings.ts";

export interface MetroConfig {
  /** « C01371 » (metro 1) or « STIF:Line::C01371: », from the open data of Île-de-France Mobilités. */
  line: string;
  /** « 99999 » or « STIF:StopPoint:Q:99999: »: a platform serves one direction, unlike a station. */
  quay: string;
  /** Regex of the destinations that do not go your way. */
  skipDestination?: string;
  /** Stations of your trip: a closure there is shown, elsewhere it is not. */
  stations?: string[];
  /** From and to, in hours: the rest of the day spends no quota. */
  hours?: [number, number];
  /** « Métro 1 », removed from the start of the messages: the badge already says it. */
  lineLabel?: string;
}

const key = () => secret("IDFM_PRIM_KEY");
const lineId = (c: MetroConfig) => /C\d+/.exec(c.line)?.[0] ?? c.line;
const quayRef = (c: MetroConfig) => (String(c.quay).includes(":") ? String(c.quay) : `STIF:StopPoint:Q:${c.quay}:`);
export const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const URL_BASE = "https://prim.iledefrance-mobilites.fr/marketplace/stop-monitoring";
// PRIM allows 1000 stop-monitoring calls a day per key: 75 s over the default 6h-20h is ~670.
const CACHE_MS = 75_000;
// The metro runs on Paris time wherever the server is.
export const metroActive = (hours: MetroConfig["hours"] = [6, 20], now = new Date()) => {
  const h = Number(now.toLocaleString("en-GB", { timeZone: "Europe/Paris", hour: "2-digit", hourCycle: "h23" }));
  return h >= hours[0] && h < hours[1];
};
let blockedUntil = 0;

export interface Departure { destination: string; time: string }
export interface Incident { level: "alert" | "warn"; title: string; text: string }

const reportsUrl = (c: MetroConfig) => `https://prim.iledefrance-mobilites.fr/marketplace/v2/navitia/line_reports/lines/${encodeURIComponent(`line:IDFM:${lineId(c)}`)}/line_reports?count=50`;
const REPORTS_CACHE_MS = 120_000;
let reportsCache: { at: number; of: string; data: Incident[] } | null = null;

const navitiaDate = (s: string) => Date.parse(`${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}T${s.slice(9, 11)}:${s.slice(11, 13)}:${s.slice(13, 15)}`);
const plain = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();

export const withoutLine = (t: string, label = "") =>
  (label && fold(t).startsWith(fold(label)) ? t.normalize("NFC").slice(label.normalize("NFC").length).replace(/^\s*:\s*/, "") : t);

async function incidents(c: MetroConfig, of: string): Promise<Incident[]> {
  if (reportsCache?.of === of && Date.now() - reportsCache.at < REPORTS_CACHE_MS) return reportsCache.data;
  const r = await fetch(reportsUrl(c), { headers: { apikey: key() }, signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error(`PRIM line_reports ${r.status}`);
  const d = (await r.json()) as any;
  const now = Date.now(), stations = (c.stations ?? []).map(fold), short = (t: string) => withoutLine(t, c.lineLabel);
  const out: Incident[] = [];
  for (const x of d.disruptions ?? []) {
    if (x.status !== "active" || (x.tags ?? []).some((t: string) => /ascenseur/i.test(t))) continue;
    const live = (x.application_periods ?? []).some((p: any) => navitiaDate(p.begin) <= now && now <= navitiaDate(p.end));
    if (!live) continue;
    const effect: string = x.severity?.effect ?? "";
    const objs = (x.impacted_objects ?? []).map((o: any) => o.pt_object ?? {});
    const lineWide = objs.some((o: any) => o.embedded_type === "line");
    const onPath = objs.some((o: any) => stations.some((st) => fold(o.name ?? "").startsWith(st)));
    const msg = (ch: string) => (x.messages ?? []).find((m: any) => m.channel?.name === ch)?.text;
    const title = plain(msg("titre") ?? x.cause ?? "Perturbation");
    const text = plain(msg("moteur") ?? msg("cbiv") ?? "");
    if (lineWide && effect === "NO_SERVICE") out.push({ level: "alert", title, text: short(title) });
    else if (lineWide) out.push({ level: "warn", title, text: short(title) });
    else if (onPath && effect === "NO_SERVICE") {
      // "République non desservie jusqu'au 22 avril 2027" reads better on a wall than the full notice.
      const names = [...new Set(objs.map((o: any) => (o.name ?? "").replace(/\s*\(.*\)$/, "")).filter(Boolean))];
      const end = Math.max(...(x.application_periods ?? []).map((p: any) => navitiaDate(p.end)));
      const until = isFinite(end) && end - now < 400 * 864e5
        ? tr(" until ", " jusqu’au ") + new Date(end - 6 * 3600_000).toLocaleDateString(tr("en-GB", "fr-FR"), { timeZone: "Europe/Paris", day: "numeric", month: "long", ...(end - now > 365 * 864e5 ? { year: "numeric" } : {}) })
        : "";
      out.push({ level: "warn", title, text: `${names.join(", ")} ${tr("closed", names.length > 1 ? "fermées" : "fermée")}${until}` });
    }
  }
  out.sort((a, b) => (a.level === b.level ? 0 : a.level === "alert" ? -1 : 1));
  reportsCache = { at: now, of, data: out.slice(0, 3) };
  return reportsCache.data;
}
let cache: { at: number; of: string; data: { departures: Departure[]; incidents: Incident[]; updated: string } } | null = null;

export const metroConfigured = (c?: Partial<MetroConfig>): c is MetroConfig => !!(key() && c?.line && c.quay);

const text = (v: unknown) => (Array.isArray(v) ? (v[0] as { value?: string })?.value : (v as { value?: string })?.value) ?? "";

async function quay(c: MetroConfig) {
  const r = await fetch(`${URL_BASE}?MonitoringRef=${encodeURIComponent(quayRef(c))}&LineRef=${encodeURIComponent(`STIF:Line::${lineId(c)}:`)}`, {
    headers: { apikey: key(), Accept: "application/json" },
    signal: AbortSignal.timeout(8000),
  });
  if (r.status === 429) blockedUntil = Date.now() + Number(r.headers.get("retry-after") ?? 3600) * 1000;
  if (!r.ok) throw new Error(`PRIM ${r.status}`);
  const d = (await r.json()) as any;
  return (d?.Siri?.ServiceDelivery?.StopMonitoringDelivery?.[0]?.MonitoredStopVisit ?? []) as any[];
}

export function pattern(source?: string): RegExp | null {
  try { return source ? new RegExp(source, "i") : null; } catch { console.warn(`metro.skipDestination is not a valid regex: ${source}`); return null; }
}

export async function metro(c: MetroConfig) {
  // A config edited while running must not show the previous platform.
  const of = JSON.stringify([c, language()]);
  if (cache?.of === of && Date.now() - cache.at < CACHE_MS) return cache.data;
  // Retrying while over quota would only push the reset further away.
  if (Date.now() < blockedUntil) throw new Error("PRIM quota exceeded");
  const visits = await quay(c), skip = pattern(c.skipDestination);
  const byDest = new Map<string, string[]>();
  const now = Date.now();
  for (const v of visits) {
    const j = v.MonitoredVehicleJourney ?? {};
    const call = j.MonitoredCall ?? {};
    const t = call.ExpectedDepartureTime ?? call.ExpectedArrivalTime ?? call.AimedDepartureTime;
    if (!t || Date.parse(t) < now - 30_000) continue;
    const dest = text(j.DestinationName) || text(call.DestinationDisplay) || text(j.DirectionName) || "?";
    if (skip?.test(dest)) continue;
    byDest.set(dest, [...(byDest.get(dest) ?? []), t]);
  }
  // Trains that stop before the end of the line still go the right way: one merged list.
  const departures = [...byDest.entries()]
    .flatMap(([destination, deps]) => deps.map((t) => ({ destination, time: t })))
    .sort((a, b) => a.time.localeCompare(b.time))
    .slice(0, 4);
  // Incidents are best effort: a failing report feed must not hide the departures.
  const inc = await incidents(c, of).catch((e) => { console.error("[metro] incidents", (e as Error).message); return [] as Incident[]; });
  cache = { at: Date.now(), of, data: { departures, incidents: inc, updated: new Date().toISOString() } };
  return cache.data;
}
