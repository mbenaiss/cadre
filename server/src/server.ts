import { existsSync } from "node:fs";
import { join } from "node:path";
import { UserError } from "../../icloud/src/errors.ts";
import { ask, resetAgent } from "./agent.ts";
import { HomeConfig, publicConfig } from "./config.ts";
import { dashboard } from "./dashboard.ts";
import { discover } from "./discovery.ts";
import { DATA_DIR, STATE_DIR, env, prepareData } from "./env.ts";
import { chosen, features, parcelsDb, served, teamId } from "./features.ts";
import { football } from "./football.ts";
import { frameToken } from "./frame-token.ts";
import { forward, haTarget } from "./ha-proxy.ts";
import { type Link, relay } from "./ha-relay.ts";
import { readHouse } from "./ha-session.ts";
import { homelab, startHomelab } from "./homelab.ts";
import { languageFrom } from "./lang.ts";
import { metro, metroActive, metroConfigured } from "./metro.ts";
import { Pairing, VALID_MINUTES, same } from "./pairing.ts";
import { parcels } from "./parcels.ts";
import { lastPerf, savePerf } from "./perf.ts";
import { listPhotos, photoFile } from "./photos.ts";
import { guestDetail, nodeDetail, proxmox, proxmoxConfigured } from "./proxmox.ts";
import { homeAssistant, settings } from "./settings.ts";
import { Setup } from "./setup.ts";

const SMALL_BODY = 64 * 1024;
// Ten seconds of speech weigh about 320 KB.
const BIG_BODY = 2 * 1024 * 1024;

export async function serve(port: number) {
  prepareData();
  const first = homeAssistant();
  if (first.locked && !first.ready) console.error("HA_URL and HA_TOKEN go together: set both, or remove both to connect Home Assistant from the screen.");
  const token = frameToken(), origin = env("WALLFRAME_ORIGIN"), only = chosen();
  const home = new HomeConfig({
    file: join(DATA_DIR, "config.json"), stateFile: join(STATE_DIR, "discovered.json"),
    chosen: () => settings.config,
    discover: () => { const { url, token, ready } = homeAssistant(); return ready ? readHouse(url, token).then(discover) : undefined; },
  });
  languageFrom(() => home.current().language);
  home.current();
  void home.refresh();
  const pairing = new Pairing();

  const link = relay(token, () => home.current().music?.playlistScript?.replace(/^script\./, ""));
  const setup = new Setup({ home, only, onHome: link.drop });

  const icloud = !only || only.has("icloud") ? await import("../../icloud/src/service.ts") : null;
  const dist = env("DASHBOARD_DIR") || new URL("../../dashboard/dist", import.meta.url).pathname;
  const wanted = !only || only.has("dashboard"), built = existsSync(join(dist, "index.html"));
  if (wanted && !built) console.warn("The dashboard is not built: run `bun install && bun run build` in dashboard/");
  const page = wanted && built ? await dashboard(dist) : null;

  const cors: Record<string, string> = origin ? {
    "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type, X-Speech-Content",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  } : {};
  const withCors = (r: Response) => { for (const [k, v] of Object.entries(cors)) r.headers.set(k, v); return r; };
  const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { ...cors, "Cache-Control": "no-store" } });
  const attempt = async (work: () => unknown) => { try { return json(await work()); } catch (e) { return json({ error: (e as Error).message }, 502); } };
  const tooBig = (req: Request) => Number(req.headers.get("content-length") ?? 0) > SMALL_BODY;
  const body = async (req: Request) => { const text = await req.text(); return text.length > SMALL_BODY ? "" : text; };
  const jsonBody = async (req: Request): Promise<any> => { try { return JSON.parse(await body(req)); } catch { return null; } };

  const server = Bun.serve<Link>({
    port, hostname: "0.0.0.0",
    // Listing shared albums or signing in can keep Apple busy for a while.
    idleTimeout: 120,
    maxRequestBodySize: BIG_BODY,
    websocket: link.websocket,
    // The default page of an error shows the source around it.
    error(e) { console.error(`request failed: ${e.message}`); return json({ error: "internal" }, 500); },
    async fetch(req, server) {
      const url = new URL(req.url), path = url.pathname, get = req.method === "GET", post = req.method === "POST";
      if (req.method === "OPTIONS") return new Response(null, { headers: cors });
      if (path === "/health") return json({ ok: true, version: env("WALLFRAME_VERSION") || undefined });
      if (get && path === "/") return new Response(null, { status: 302, headers: { Location: "/app/index.html" } });

      const file = page?.(req.method, path, req.headers.get("accept-encoding"), req.headers.get("host"), req.headers.get("x-forwarded-proto") === "https");
      if (file) {
        // Tells which screen runs which version.
        if (/\/index-[\w-]+\.js$/.test(path)) console.log(`${path} -> ${server.requestIP(req)?.address}`);
        return withCors(file);
      }

      const speech = post && path.startsWith("/ha/api/stt/");
      if (tooBig(req) && !speech) return json({ error: "too_large" }, 413);

      if (post && path === "/pair") {
        const code = (await jsonBody(req))?.code, result = pairing.try(code);
        if (result.status !== 200) return json({ error: result.error }, result.status);
        console.log(`A screen is paired: ${server.requestIP(req)?.address}`);
        return json({ token });
      }

      const site = `${req.headers.get("x-forwarded-proto") === "https" ? "https" : "http"}://${req.headers.get("host")}`;
      // Before the token: it is Home Assistant that sends the browser here.
      if (get && path === "/setup/home/back") {
        return new Response(null, { status: 302, headers: { Location: `/app/index.html#setup=${await setup.back(url.searchParams)}` } });
      }

      // Checked before the token: a browser can send none with these.
      const house = homeAssistant(), haReady = house.ready;
      const target = haReady ? haTarget(req.method, path) : null;
      if (haReady && get && path === "/ha/api/websocket") {
        return server.upgrade(req, { data: { state: "waiting" } }) ? undefined : json({ error: "websocket_expected" }, 426);
      }
      if (target && !target.auth) return withCors(await forward(house, target, url.search, req));

      if (!same(req.headers.get("authorization")?.replace(/^Bearer /i, "") ?? "", token)) return json({ error: "unauthorized" }, 401);

      if (target) return withCors(await forward(house, target, url.search, req, post ? await req.arrayBuffer() : undefined));
      if (path.startsWith("/ha/")) return json({ error: "not_found" }, 404);

      if (post && path === "/pair/new") return json({ code: pairing.renew(), validMinutes: VALID_MINUTES });
      if (get && path === "/config") { const c = await home.fresh(); return json({ ...publicConfig(c, features(c, only)), ...(haReady ? {} : { setup: true }) }); }
      if (path === "/setup" || path.startsWith("/setup/")) {
        try {
          const answer = await setup.handle({ method: req.method, path, body: post ? await jsonBody(req) : null, site, query: url.searchParams });
          return answer === undefined ? json({ error: "not_found" }, 404) : json(answer);
        } catch (e) {
          if (e instanceof UserError) return json({ error: e.code }, e.status);
          throw e;
        }
      }

      const action = icloud?.icloudAction(req.method, path);
      if (action) {
        const { status, data } = await icloud!.handle(action, post ? await body(req) : undefined);
        return json(data, status);
      }

      const c = home.current(), on = (name: Parameters<typeof served>[0]) => served(name, c, only);
      if (on("photos")) {
        if (path === "/frame/perf") {
          if (post) return savePerf(await jsonBody(req)) ? json({ ok: true }) : json({ error: "bad_request" }, 400);
          return json(lastPerf());
        }
        if (get && path === "/photos") return attempt(listPhotos);
        const m = get && /^\/photos\/([a-z]+)\/([^/]+)$/.exec(path);
        if (m) {
          const f = await photoFile(m[2]!, m[1]!).catch((e) => { console.warn(`photo ${m[2]}: ${e.message}`); return null; });
          if (!f) return json({ error: "not found" }, 404);
          // Family photos never stay on the flash of the frame, which anyone can pull with a USB cable.
          return new Response(f, { headers: { ...cors, "Content-Type": "image/jpeg", "Cache-Control": "no-store" } });
        }
      }

      if (on("assistant") && post && path === "/agent") {
        const { text, context } = (await jsonBody(req)) ?? {};
        if (typeof text !== "string" || !text.trim()) return json({ error: "empty" }, 400);
        return attempt(async () => ({ text: await ask(text.trim().slice(0, 2000), String(context ?? "").slice(0, 4000), { prompt: c.assistant?.prompt }) }));
      }
      if (on("assistant") && post && path === "/agent/reset") { resetAgent(); return json({ ok: true }); }
      if (on("metro") && get && path === "/metro") {
        if (!metroConfigured(c.metro)) return json({ error: "no_key" }, 503);
        if (!metroActive(c.metro.hours)) return json({ error: "off_hours" }, 503);
        return attempt(() => metro(c.metro));
      }
      if (on("proxmox") && get && path.startsWith("/proxmox")) {
        const m = /^\/proxmox(?:\/(?:node\/([a-z0-9-]+)|(qemu|lxc)\/([a-z0-9-]+)\/(\d+)))?$/.exec(path);
        if (m) {
          if (!proxmoxConfigured(c.proxmox)) return json({ error: "no_token" }, 503);
          const hosts: string[] = c.proxmox.hosts;
          return attempt(() => (m[1] ? nodeDetail(hosts, m[1]) : m[2] ? guestDetail(hosts, m[3]!, m[2], +m[4]!) : proxmox(hosts)));
        }
      }
      if (on("football") && get && path === "/football") return teamId(c) ? attempt(() => football(teamId(c))) : json({ error: "no_team" }, 503);
      // Screens and servers installed before the rename ask for /colis.
      if (on("parcels") && get && (path === "/parcels" || path === "/colis")) {
        const db = parcelsDb(c);
        return existsSync(db) ? attempt(() => ({ parcels: parcels(db) })) : json({ error: "no_db" }, 503);
      }
      if (on("homelab") && get && path === "/homelab") return json(homelab());

      return json({ error: "not found" }, 404);
    },
  });

  const list = Object.entries(features(home.current(), only)).filter(([, yes]) => yes).map(([name]) => name);
  console.log(`Wallframe listens on port ${server.port} (${list.join(", ")})`);
  if (page) {
    console.log(`Open http://<address of this machine>:${env("WALLFRAME_PORT") || server.port} on the screen, then enter the code ${pairing.code} (valid ${VALID_MINUTES} minutes, start again for a new one)`);
  }
  if (!only || only.has("homelab")) startHomelab(() => (served("homelab", home.current(), only) ? home.current().homelab : null) ?? []);
  icloud?.start();
  return server;
}
