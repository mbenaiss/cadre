// Last result / live score / next fixture of one team from ESPN's public site API (no key). The id of a team is in the
// address of its page: espn.com/soccer/team/_/id/86/real-madrid.
import { language, tr } from "./lang.ts";

const schedule = (team: string) => `https://site.api.espn.com/apis/site/v2/sports/soccer/all/teams/${encodeURIComponent(team)}/schedule`;
const leagues = (): Record<string, string> => ({
  "esp.1": "LaLiga",
  "uefa.champions": tr("Champions League", "Ligue des champions"),
  "esp.copa_del_rey": tr("Copa del Rey", "Coupe du Roi"),
  "esp.super_cup": tr("Super Cup", "Supercoupe"),
  "club.friendly": tr("Friendly", "Amical"),
  "fifa.cwc": tr("Club World Cup", "Coupe du monde des clubs"),
  "uefa.super_cup": tr("UEFA Super Cup", "Supercoupe d’Europe"),
});

/** For a list of teams: empty when the code of the league would say nothing to a person. */
export const leagueName = (slug: string) => leagues()[slug] ?? (slug.includes(".w.") ? tr("Women", "Féminines") : "");

export interface Side { name: string; short: string; logo: string; score: number | null; us: boolean }
export interface Match {
  date: string; league: string; venue: string; state: "pre" | "in" | "post";
  detail: string; home: Side; away: Side; result: "W" | "D" | "L" | null;
}

let cache: { at: number; of: string; ttl: number; data: { last: Match | null; next: Match | null; live: Match | null } } | null = null;

function side(c: any, team: string): Side {
  const t = c.team ?? {};
  const s = c.score;
  const v = s == null ? null : typeof s === "object" ? s.value ?? Number(s.displayValue) : Number(s);
  return {
    name: t.shortDisplayName ?? t.displayName ?? "?",
    short: t.abbreviation ?? "",
    logo: t.logos?.[0]?.href ?? t.logo ?? "",
    score: v == null || Number.isNaN(v) ? null : v,
    us: String(t.id) === team,
  };
}

function match(e: any, team: string): Match | null {
  const c = e.competitions?.[0];
  if (!c) return null;
  const home = c.competitors?.find((x: any) => x.homeAway === "home");
  const away = c.competitors?.find((x: any) => x.homeAway === "away");
  if (!home || !away) return null;
  const st = c.status?.type ?? {};
  const h = side(home, team), a = side(away, team);
  const m: Match = {
    date: e.date, league: leagues()[e.league?.slug] ?? e.league?.abbreviation ?? e.league?.name ?? "",
    venue: c.venue?.fullName ?? "", state: st.state ?? "pre", detail: c.status?.displayClock && st.state === "in" ? c.status.displayClock : st.shortDetail ?? "",
    home: h, away: a, result: null,
  };
  if (m.state === "post" && h.score != null && a.score != null) {
    const [us, them] = h.us ? [h.score, a.score] : [a.score, h.score];
    m.result = us > them ? "W" : us < them ? "L" : "D";
  }
  return m;
}

const logos = new Map<string, string>();

// The frame cannot reach ESPN's CDN, so logos travel inside the JSON as small data URIs.
async function inlineLogo(url: string): Promise<string> {
  if (!url) return "";
  const hit = logos.get(url);
  if (hit !== undefined) return hit;
  const u = new URL(url);
  const src = u.hostname === "a.espncdn.com" && u.pathname.startsWith("/i/")
    ? `https://a.espncdn.com/combiner/i?img=${encodeURIComponent(u.pathname)}&w=80&h=80`
    : url;
  try {
    const r = await fetch(src, { headers: { "User-Agent": "wallframe" }, signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error(`logo ${r.status}`);
    const data = `data:${r.headers.get("content-type") ?? "image/png"};base64,${Buffer.from(await r.arrayBuffer()).toString("base64")}`;
    logos.set(url, data);
    return data;
  } catch (e) {
    console.error("[football] logo", url, (e as Error).message);
    return "";
  }
}

async function withLogos(m: Match | null): Promise<Match | null> {
  if (!m) return m;
  const [h, a] = await Promise.all([inlineLogo(m.home.logo), inlineLogo(m.away.logo)]);
  return { ...m, home: { ...m.home, logo: h }, away: { ...m.away, logo: a } };
}

async function events(url: string, team: string): Promise<Match[]> {
  const r = await fetch(url, { headers: { "User-Agent": "wallframe" }, signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error(`ESPN ${r.status}`);
  const d = (await r.json()) as any;
  return (d.events ?? []).map((e: any) => match(e, team)).filter(Boolean) as Match[];
}

export async function football(team: string) {
  const of = team + language();
  if (cache?.of === of && Date.now() - cache.at < cache.ttl) return cache.data;
  const all = (await Promise.all([events(schedule(team), team), events(`${schedule(team)}?fixture=true`, team)])).flat();
  const seen = new Set<string>();
  const ms = all.filter((m) => !seen.has(m.date + m.home.name) && seen.add(m.date + m.home.name))
    .sort((a, b) => a.date.localeCompare(b.date));
  const now = Date.now();
  const [live, last, next] = await Promise.all([
    ms.find((m) => m.state === "in") ?? null,
    ms.filter((m) => m.state === "post").at(-1) ?? null,
    ms.find((m) => m.state === "pre" && Date.parse(m.date) > now - 3 * 3600_000) ?? null,
  ].map(withLogos));
  // Poll fast around kick-off so the live score and final result show up quickly.
  const soon = next && Date.parse(next.date) - now < 15 * 60_000;
  cache = { at: now, of, ttl: live || soon ? 60_000 : 15 * 60_000, data: { last, next, live } };
  return cache.data;
}
