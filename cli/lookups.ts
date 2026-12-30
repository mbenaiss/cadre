import { tr } from "./lang.ts";

/** Searches in public services, so that nobody has to look for a technical number. */

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;
const TIMEOUT_MS = 10_000;

async function getJson(fetcher: Fetch, url: string, headers: Record<string, string> = {}): Promise<any> {
  const r = await fetcher(url, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!r.ok) throw Object.assign(new Error(`HTTP ${r.status}`), { status: r.status });
  return r.json();
}

export type Stop = { line: string; name: string; town: string; badge: string; mode: string; quays: string[] };

/** The stops of a line of Ile-de-France, from the open data of the network (no key). */
export async function findStops(line: string, stop: string, fetcher: Fetch = fetch): Promise<Stop[]> {
  const text = (v: string) => v.replace(/["\\]/g, " ").trim();
  const query = new URLSearchParams({ limit: "60", where: `search(stop_name,"${text(stop)}") and shortname="${text(line)}"` });
  const { results = [] } = await getJson(fetcher, `https://data.iledefrance-mobilites.fr/api/explore/v2.1/catalog/datasets/arrets-lignes/records?${query}`);
  const stops = new Map<string, Stop>();
  for (const r of results) {
    const id = /^IDFM:(C\d+)$/.exec(r.id)?.[1], quay = /^IDFM:(\d+)$/.exec(r.stop_id)?.[1];
    if (!id || !quay) continue;
    const key = [id, r.stop_name, r.nom_commune].join("|");
    const found: Stop = stops.get(key) ?? { line: id, name: r.stop_name, town: r.nom_commune ?? "", badge: r.shortname, mode: r.mode ?? "", quays: [] };
    if (!found.quays.includes(quay)) found.quays.push(quay);
    stops.set(key, found);
  }
  // A number is often shared with buses of the suburbs.
  return [...stops.values()].sort((a, b) => Number(a.mode === "Bus") - Number(b.mode === "Bus"));
}

/** Where the next trains of a platform go: its only visible difference with the one across. Throws on a refused key. */
export async function destinations(line: string, quay: string, key: string, fetcher: Fetch = fetch): Promise<string[]> {
  const query = new URLSearchParams({ MonitoringRef: `STIF:StopPoint:Q:${quay}:`, LineRef: `STIF:Line::${line}:` });
  try {
    const d = await getJson(fetcher, `https://prim.iledefrance-mobilites.fr/marketplace/stop-monitoring?${query}`, { apikey: key });
    const visits: any[] = d?.Siri?.ServiceDelivery?.StopMonitoringDelivery?.[0]?.MonitoredStopVisit ?? [];
    return [...new Set(visits.map((v) => v?.MonitoredVehicleJourney?.DestinationName?.[0]?.value).filter((x) => typeof x === "string"))];
  } catch (e) {
    const { status } = e as { status?: number };
    if (status === 401 || status === 403) throw new Error(tr("the key is refused by Ile-de-France Mobilités", "la clé est refusée par Île-de-France Mobilités"));
    // Some stops of the open data are unknown to the real-time service.
    if (status === 400 || status === 404) return [];
    throw e;
  }
}

export type Team = { id: string; name: string; league: string };

export async function findTeams(name: string, fetcher: Fetch = fetch): Promise<Team[]> {
  const query = new URLSearchParams({ query: name.trim(), type: "team", sport: "soccer", limit: "8" });
  const { items = [] } = await getJson(fetcher, `https://site.web.api.espn.com/apis/common/v3/search?${query}`, { "User-Agent": "cadre" });
  return items.filter((t: any) => t?.id && t?.displayName).map((t: any) => ({ id: String(t.id), name: String(t.displayName), league: String(t.defaultLeagueSlug ?? "") }));
}

/** Asks a Proxmox server its version with the token. Returns what is wrong, or undefined. */
export async function proxmoxProblem(host: string, token: string, fetcher: Fetch = fetch): Promise<string | undefined> {
  try {
    const r = await fetcher(`https://${/:\d+$/.test(host) ? host : `${host}:8006`}/api2/json/version`, {
      headers: { Authorization: `PVEAPIToken=${token}` }, signal: AbortSignal.timeout(6000),
      // Proxmox signs its own certificate, and the server of the frame accepts it too.
      tls: { rejectUnauthorized: false },
    } as RequestInit);
    if (r.ok) return undefined;
    return r.status === 401 ? tr(`${host} refuses the token`, `${host} refuse le jeton`) : tr(`${host} answered ${r.status}`, `${host} a répondu ${r.status}`);
  } catch { return tr(`${host} does not answer`, `${host} ne répond pas`); }
}
