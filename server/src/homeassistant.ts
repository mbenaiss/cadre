import dns from "node:dns/promises";
import { socketUrl } from "./ha-session.ts";

export type HaError = "not_set" | "bad_address" | "local_name" | "this_machine" | "unreachable" | "certificate" | "not_home_assistant" | "wrong_token";

export type Found = { ok: true; url: string; name?: string; version?: string; timeZone?: string };
export type Refused = { ok: false; error: HaError; url: string };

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
      return { ok: false, error: host.endsWith(".local") || !host.includes(".") ? "local_name" : "unreachable", url: list[0]! };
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
  const { code = "", message = "" } = e as { code?: string; message?: string };
  if (/CERT|SELF_SIGNED|TLS|SSL|ISSUER/i.test(`${code} ${message}`)) return { ok: false, error: "certificate", url };
  return { ok: false, error: "unreachable", url };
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
  if (!r.ok || typeof data?.version !== "string") return { ok: false, error: r.status >= 500 ? "unreachable" : "not_home_assistant", url };
  const text = (v: unknown) => (typeof v === "string" && v ? v : undefined);
  return { ok: true, url, version: data.version, name: text(data.location_name), timeZone: text(data.time_zone) };
}

// --- found on the network ---------------------------------------------------------------------------------------------

const PRIVATE = /^(?:10\.\d+|192\.168|172\.(?:1[6-9]|2\d|3[01]))\.\d+\.\d+$/;
const AT_ONCE = 64;

/**
 * The Home Assistants next to `near`, the address the screen uses for this server: a container sees neither the names in
 * .local nor the network of its machine. One port is asked, on private addresses only.
 */
export async function nearby(near: string, net: Pick<Network, "fetch"> = network, waitMs = 1500): Promise<string[]> {
  if (!PRIVATE.test(near)) return [];
  const prefix = near.slice(0, near.lastIndexOf(".") + 1), found: string[] = [];
  const hosts = Array.from({ length: 254 }, (_, i) => prefix + (i + 1));
  const worker = async () => {
    for (let host = hosts.shift(); host; host = hosts.shift()) {
      const url = `http://${host}:8123`;
      try {
        const r = await net.fetch(`${url}/manifest.json`, { redirect: "manual", signal: AbortSignal.timeout(waitMs) });
        if ((await r.json() as { name?: unknown })?.name === "Home Assistant") found.push(url);
      } catch { /* nobody there */ }
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, worker));
  return found.sort();
}

// --- sign-in with the account of the person, https://developers.home-assistant.io/docs/auth_api -------------------------

const TOKEN_DAYS = 3650;

/** The page of Home Assistant where the person signs in. It comes back to `back`, on the site of `client`. */
export const signInPage = (url: string, client: string, back: string, state: string) =>
  `${url}/auth/authorize?${new URLSearchParams({ client_id: client, redirect_uri: back, state })}`;

/** Turns the code of the sign-in into a token of its own, that the person can see and remove in their profile. */
export async function tokenFromCode(url: string, client: string, code: string, net: Pick<Network, "fetch"> = network, now = new Date()): Promise<string> {
  const ask = (fields: Record<string, string>) => net.fetch(`${url}/auth/token`, { method: "POST", body: new URLSearchParams(fields), redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS) });
  const r = await ask({ grant_type: "authorization_code", code, client_id: client });
  const { access_token, refresh_token } = (r.ok ? await r.json() : {}) as { access_token?: string; refresh_token?: string };
  if (!access_token) throw new Error(`the sign-in was refused (${r.status})`);
  // The name must be new: Home Assistant refuses two tokens with the same one.
  const token = await longLived(url, access_token, `Wallframe ${now.toISOString().slice(0, 19).replace("T", " ")}`);
  // The session of the sign-in is not needed any more.
  if (refresh_token) await ask({ action: "revoke", token: refresh_token }).catch(() => {});
  return token;
}

function longLived(url: string, accessToken: string, name: string): Promise<string> {
  const { promise, resolve, reject } = Promise.withResolvers<string>();
  const ws = new WebSocket(socketUrl(url)), timer = setTimeout(() => reject(new Error("no answer in time")), TIMEOUT_MS);
  ws.onmessage = ({ data }) => {
    let m: any;
    try { m = JSON.parse(String(data)); } catch { reject(new Error("unexpected answer")); return; }
    if (m.type === "auth_required") ws.send(JSON.stringify({ type: "auth", access_token: accessToken }));
    else if (m.type === "auth_ok") ws.send(JSON.stringify({ id: 1, type: "auth/long_lived_access_token", client_name: name, lifespan: TOKEN_DAYS }));
    else if (m.id === 1 && m.success && typeof m.result === "string") resolve(m.result);
    else reject(new Error("Home Assistant gave no token"));
  };
  ws.onerror = ws.onclose = () => reject(new Error("connection closed"));
  return promise.finally(() => { clearTimeout(timer); ws.close(); });
}
