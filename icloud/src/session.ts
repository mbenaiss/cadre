// HTTP session with Apple: cookies, the tokens Apple returns as headers, and its error formats.
import { AppleError, OfflineError } from "./errors";

export interface Cookie { name: string; value: string; domain: string; path: string; expires: number | null }
export interface SavedSession { account: string; data: Record<string, string>; cookies: Cookie[] }
export interface Reply { status: number; ok: boolean; json: any; text: string }
export type Fetch = (url: string, init: RequestInit) => Promise<Response>;

const HOME = "https://www.icloud.com";
const AGENT = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36";
const KEPT_HEADERS: Record<string, string> = {
  "X-Apple-ID-Account-Country": "account_country",
  "X-Apple-ID-Session-Id": "session_id",
  "X-Apple-Session-Token": "session_token",
  "X-Apple-TwoSV-Trust-Token": "trust_token",
  "X-Apple-TwoSV-Trust-Eligible": "trust_eligible",
  "X-Apple-I-Rscd": "apple_rscd",
  "X-Apple-I-Ercd": "apple_ercd",
  scnt: "scnt",
};

export function parseSetCookie(line: string, host: string): Cookie | null {
  const [pair = "", ...attrs] = line.split(";");
  const eq = pair.indexOf("=");
  if (eq < 1) return null;
  const c: Cookie = { name: pair.slice(0, eq).trim(), value: pair.slice(eq + 1).trim(), domain: host, path: "/", expires: null };
  let maxAge: number | null = null;
  for (const a of attrs) {
    const i = a.indexOf("=");
    const key = (i < 0 ? a : a.slice(0, i)).trim().toLowerCase();
    const value = i < 0 ? "" : a.slice(i + 1).trim();
    if (key === "domain" && value) c.domain = "." + value.replace(/^\./, "").toLowerCase();
    else if (key === "path" && value.startsWith("/")) c.path = value;
    else if (key === "max-age" && /^-?\d+$/.test(value)) maxAge = Date.now() + Number(value) * 1000;
    else if (key === "expires" && !Number.isNaN(Date.parse(value))) c.expires = Date.parse(value);
  }
  if (maxAge !== null) c.expires = maxAge;
  return c;
}

const matches = (c: Cookie, host: string, path: string) =>
  (c.domain.startsWith(".") ? host === c.domain.slice(1) || host.endsWith(c.domain) : host === c.domain) &&
  (path === c.path || path.startsWith(c.path.endsWith("/") ? c.path : c.path + "/")) &&
  (c.expires === null || c.expires > Date.now());

export class Session {
  data: Record<string, string>;
  cookies: Cookie[];
  constructor(saved: Pick<SavedSession, "data" | "cookies"> | null, private fetcher: Fetch = fetch) {
    this.data = { ...saved?.data };
    this.cookies = [...(saved?.cookies ?? [])];
    this.data.client_id ||= "auth-" + crypto.randomUUID();
  }

  /** `bare` sends neither cookies nor default headers and leaves refusals to the caller. */
  async request(method: string, url: string, o: { headers?: Record<string, string>; body?: unknown; timeout?: number; bare?: boolean } = {}): Promise<Reply> {
    const { hostname, pathname } = new URL(url);
    const headers: Record<string, string> = { "User-Agent": AGENT, ...(o.bare ? {} : { Origin: HOME, Referer: HOME + "/" }), ...o.headers };
    const sent = this.cookies.filter((c) => matches(c, hostname, pathname)).sort((a, b) => b.path.length - a.path.length);
    if (!o.bare && sent.length) headers.Cookie = sent.map((c) => `${c.name}=${c.value}`).join("; ");
    const body = o.body === undefined ? undefined : typeof o.body === "string" ? o.body : JSON.stringify(o.body);
    let r: Response, text: string;
    try {
      r = await this.fetcher(url, { method, headers, body, signal: AbortSignal.timeout(o.timeout ?? 30_000) });
      text = await r.text();
    } catch {
      throw new OfflineError();
    }
    for (const line of r.headers.getSetCookie()) {
      const c = parseSetCookie(line, hostname);
      if (!c) continue;
      this.cookies = this.cookies.filter((k) => k.name !== c.name || k.domain !== c.domain || k.path !== c.path);
      if (c.expires === null || c.expires > Date.now()) this.cookies.push(c);
    }
    const isJson = /^(application|text)\/json/.test(r.headers.get("Content-Type") ?? "");
    let json: any = null;
    if (isJson && text) try { json = JSON.parse(text); } catch { /* the text is enough to report it */ }
    const reply = { status: r.status, ok: r.ok, json, text };
    if (o.bare) return reply;

    for (const [header, key] of Object.entries(KEPT_HEADERS)) {
      const v = r.headers.get(header);
      if (v) this.data[key] = v;
    }
    if (r.status === 503) throw new OfflineError();
    if (!r.ok && (!isJson || [421, 450, 500].includes(r.status))) throw new AppleError(String(r.status), r.statusText || "refused");
    if (!isJson) {
      if (this.data.apple_rscd === "401") throw new AppleError("401", "Invalid username/password combination.");
      return reply;
    }
    if (json && !Array.isArray(json)) {
      if (json.hasError) {
        const e = json.service_errors?.[0];
        throw new AppleError(String(e?.code ?? "Unknown"), e?.message ?? "Unknown");
      }
      if (!json.success) {
        const reason = json.errorMessage || json.reason || json.errorReason || (json.error && String(json.error));
        if (reason) throw new AppleError(String(json.errorCode || json.serverErrorCode || json.error || "Unknown"), String(reason));
      }
    }
    return reply;
  }
}
