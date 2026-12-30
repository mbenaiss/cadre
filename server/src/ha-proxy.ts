// The few Home Assistant addresses a screen needs besides the WebSocket. The token of Home Assistant stays here: it is added on the way, and
// never sent to an address that a client could choose.
import type { HomeAssistant } from "./settings.ts";

export interface Target { path: string; auth: boolean; image: boolean }

const ROUTES: { method: string; prefix: string; auth: boolean; image: boolean }[] = [
  { method: "GET", prefix: "/api/calendars/", auth: true, image: false },
  { method: "POST", prefix: "/api/stt/", auth: true, image: false },
  // An <img> cannot send a token: Home Assistant checks the one in the address itself.
  { method: "GET", prefix: "/api/media_player_proxy/", auth: false, image: true },
  { method: "GET", prefix: "/api/image/serve/", auth: false, image: true },
];

/** The address to ask in Home Assistant for « /ha/api/... », or null when it is not one of the known ones. */
export function haTarget(method: string, pathname: string): Target | null {
  const path = pathname.slice(3), route = ROUTES.find((r) => r.method === method && path.startsWith(r.prefix));
  if (!pathname.startsWith("/ha/") || !route) return null;
  const rest = path.slice(route.prefix.length);
  // A server behind may decode once more than this one: no encoded slash, dot, percent or control character.
  if (/%(?:2f|5c|2e|25|[01][0-9a-f]|7f)/i.test(rest) || /%(?![0-9a-f]{2})/i.test(rest)) return null;
  if (!/^[\w.,:@~+=!$'()*%-]+(?:\/[\w.,:@~+=!$'()*%-]+)*$/.test(rest) || rest.split("/").some((s) => /^\.+$/.test(s))) return null;
  return { path, auth: route.auth, image: route.image };
}

const json = (error: string, status: number) => Response.json({ error }, { status });

export async function forward(home: HomeAssistant, target: Target, search: string, req: Request, body?: ArrayBuffer): Promise<Response> {
  const headers = new Headers();
  if (target.auth) headers.set("Authorization", `Bearer ${home.token}`);
  for (const name of ["Content-Type", "X-Speech-Content"]) { const v = req.headers.get(name); if (v && req.method === "POST") headers.set(name, v); }
  let r: Response;
  try {
    r = await fetch(home.url + target.path + search, {
      method: req.method, headers, body, redirect: "manual", signal: AbortSignal.any([req.signal, AbortSignal.timeout(60_000)]),
    });
  } catch { return json("home_assistant_unreachable", 502); }
  // A 401 would send the screen to its pairing page, although its own token is right.
  if (r.status === 401 || r.status === 403) return json("home_assistant_refused", 502);
  if (r.status >= 300 && r.status < 400) return json("home_assistant_redirect", 502);
  const type = r.headers.get("content-type") ?? "";
  if (target.image && r.ok && !type.startsWith("image/")) return json("not_an_image", 502);
  const out = new Headers({
    "Content-Type": type || "application/octet-stream", "X-Content-Type-Options": "nosniff",
    // A picture opened on its own, an SVG for example, must not run a script next to the token of the frame.
    "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
  });
  const cache = r.headers.get("cache-control");
  if (cache) out.set("Cache-Control", cache);
  return new Response(r.body, { status: r.status, headers: out });
}
