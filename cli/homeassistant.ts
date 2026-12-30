import dns from "node:dns/promises";
import { tr } from "./lang.ts";

export type HaError = "not_set" | "bad_address" | "local_name" | "this_machine" | "unreachable" | "certificate" | "not_home_assistant" | "wrong_token";

export type Found = { ok: true; url: string; name?: string; version?: string; timeZone?: string };
export type Refused = { ok: false; error: HaError; url: string; detail?: string };

export interface Network {
  fetch: (url: string, init?: RequestInit) => Promise<Response>;
  resolve: (host: string) => Promise<unknown>;
}
const network: Network = { fetch: (url, init) => fetch(url, init), resolve: (host) => dns.lookup(host) };
const TIMEOUT_MS = 8000;

/**
 * The addresses to try for what was typed: `homeassistant.local`, `192.0.2.10:8123` or a page copied from a browser.
 * Without a port, http tries the usual one of Home Assistant first.
 */
export function addresses(typed: string): string[] {
  const text = typed.trim();
  if (!text || /\s/.test(text)) return [];
  let url: URL;
  try { url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `http://${text}`); } catch { return []; }
  if (!/^https?:$/.test(url.protocol) || !url.hostname || url.username || url.password) return [];
  // `URL` drops a port that is the default one, so it has to be read in the text.
  const port = /^(?:[a-z]+:\/\/)?(?:\[[^\]]*\]|[^/:?#]+):\d+/i.test(text);
  if (port || url.protocol === "https:") return [url.origin];
  return [`http://${url.hostname}:8123`, url.origin];
}

const bare = (host: string) => host.replace(/^\[|\]$/g, "").toLowerCase();
const isIp = (host: string) => /^\d+(\.\d+){3}$/.test(host) || host.includes(":");
const thisMachine = (host: string) => host === "localhost" || host.endsWith(".localhost") || /^127\./.test(host) || host === "::1" || host === "0.0.0.0";

/** Checks an address without any token: is it there, and is it Home Assistant? */
export async function findHomeAssistant(typed: string, net: Network = network): Promise<Found | Refused> {
  const list = addresses(typed);
  if (!list.length) return { ok: false, error: typed.trim() ? "bad_address" : "not_set", url: typed.trim() };
  const host = bare(new URL(list[0]!).hostname);
  if (thisMachine(host)) return { ok: false, error: "this_machine", url: list[0]! };
  if (!isIp(host)) {
    try { await net.resolve(host); } catch {
      return { ok: false, error: host.endsWith(".local") || !host.includes(".") ? "local_name" : "unreachable", url: list[0]!, detail: tr(`the name ${host} is unknown`, `le nom ${host} est inconnu`) };
    }
  }
  let refused: Refused | undefined;
  for (const url of list) {
    const r = await probe(url, net);
    if (r.ok) return r;
    // Something that answers says more than a closed port.
    if (!refused || refused.error === "unreachable") refused = r;
  }
  return refused!;
}

async function probe(url: string, net: Network): Promise<Found | Refused> {
  let r: Response;
  try { r = await net.fetch(`${url}/manifest.json`, { signal: AbortSignal.timeout(TIMEOUT_MS) }); } catch (e) { return failed(url, e); }
  const data = await r.json().catch(() => null) as { name?: unknown } | null;
  if (!r.ok || data?.name !== "Home Assistant") return { ok: false, error: "not_home_assistant", url };
  // http redirected to https: the token must go straight to the final address.
  return { ok: true, url: r.url ? new URL(r.url).origin : url };
}

function failed(url: string, e: unknown): Refused {
  const { code = "", message = "", name = "" } = e as { code?: string; message?: string; name?: string };
  if (/CERT|SELF_SIGNED|TLS|SSL|ISSUER/i.test(`${code} ${message}`)) return { ok: false, error: "certificate", url, detail: code || message };
  const detail = name === "TimeoutError" ? tr("no answer after 8 seconds", "pas de réponse au bout de 8 secondes") : code || message;
  return { ok: false, error: "unreachable", url, detail };
}

/** Checks the token on an address that findHomeAssistant accepted. */
export async function checkToken(url: string, token: string, net: Network = network): Promise<Found | Refused> {
  if (!token) return { ok: false, error: "not_set", url };
  let r: Response;
  try {
    r = await net.fetch(`${url}/api/config`, { headers: { Authorization: `Bearer ${token}` }, redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (e) { return failed(url, e); }
  if (r.status === 401 || r.status === 403) return { ok: false, error: "wrong_token", url };
  const data = await r.json().catch(() => null) as { version?: unknown; location_name?: unknown; time_zone?: unknown } | null;
  if (!r.ok || typeof data?.version !== "string") return { ok: false, error: r.status >= 500 ? "unreachable" : "not_home_assistant", url, detail: `HTTP ${r.status}` };
  const text = (v: unknown) => (typeof v === "string" && v ? v : undefined);
  return { ok: true, url, version: data.version, name: text(data.location_name), timeZone: text(data.time_zone) };
}

/** What went wrong, and what to do, in one or two sentences. */
export function explain(r: Refused): string {
  const why = r.detail ? ` (${r.detail})` : "";
  switch (r.error) {
    case "not_set": return tr("Home Assistant is not set yet: cadre setup.", "Home Assistant n'est pas encore réglé : cadre setup.");
    case "bad_address": return tr("This is not an address. It looks like http://192.0.2.10:8123.", "Ce n'est pas une adresse. Elle ressemble à http://192.0.2.10:8123.");
    case "local_name": return tr(
      `The server runs in a container, where this name does not work${why}. Type the IP address instead: in Home Assistant, Settings › System › Network.`,
      `Le serveur tourne dans un conteneur, où ce nom ne marche pas${why}. Tape plutôt l'adresse IP : dans Home Assistant, Paramètres › Système › Réseau.`);
    case "this_machine": return tr(
      "In a container, this address is the container itself. Type the address of this machine on your network.",
      "Dans un conteneur, cette adresse désigne le conteneur lui-même. Tape l'adresse de cette machine sur ton réseau.");
    case "unreachable": return tr(
      `Nothing answers at ${r.url}${why}. Check the address in a browser on the same network, and that Home Assistant is running.`,
      `Rien ne répond à ${r.url}${why}. Vérifie l'adresse dans un navigateur du même réseau, et que Home Assistant est allumé.`);
    case "certificate": return tr(
      `The certificate of ${r.url} is refused${why}. Use the local http address, or an address with a valid certificate.`,
      `Le certificat de ${r.url} est refusé${why}. Utilise l'adresse locale en http, ou une adresse avec un certificat valide.`);
    case "not_home_assistant": return tr(
      `Something answers at ${r.url}, but it is not Home Assistant${why}. Check the port: 8123 unless you changed it.`,
      `Quelque chose répond à ${r.url}, mais ce n'est pas Home Assistant${why}. Vérifie le port : 8123 sauf si tu l'as changé.`);
    case "wrong_token": return tr(
      "Home Assistant refuses this token. Copy it again in full, or create a new one.",
      "Home Assistant refuse ce jeton. Recopie-le en entier, ou crées-en un nouveau.");
  }
}
