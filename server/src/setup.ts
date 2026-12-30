// Everything a person sets from the frame: Home Assistant, the language and the optional features. The routes are behind
// the token of the frame, except the return of the sign-in, which carries a number used once.
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { UserError } from "../../icloud/src/errors.ts";
import { Sealer } from "../../icloud/src/seal.ts";
import { hosts, matching, origin, probes, proxmoxToken, secretText, target, text } from "./checks.ts";
import type { HomeConfig, Json } from "./config.ts";
import { DATA_DIR, env } from "./env.ts";
import { OPTIONAL, type Feature, assistantHere, features } from "./features.ts";
import { checkToken, findHomeAssistant, nearby, signInPage, tokenFromCode } from "./homeassistant.ts";
import { destinations, findStops, findTeams, proxmoxProblem } from "./lookups.ts";
import { type Change, homeAssistant, secret, settings } from "./settings.ts";

type Id = Exclude<Feature, "photos">;
const IDS = OPTIONAL.filter((f): f is Id => f !== "photos");
const SIGN_IN_MS = 10 * 60_000;
const MODES: Record<string, string> = { Metro: "Métro", RapidTransit: "RER", LocalTrain: "Ligne", Tramway: "Tramway" };

export interface SetupOptions {
  home: HomeConfig;
  only: Set<string> | null;
  /** Another Home Assistant, or another token. */
  onHome: () => void;
}
/** `site` is the address of this server as the browser knows it. */
export interface Call { method: string; path: string; body: any; site: string; query: URLSearchParams }

export class Setup {
  #sealer = new Sealer();
  #signIn: { state: string; url: string; client: string; until: number } | null = null;
  #search: Promise<string[]> | null = null;
  constructor(private o: SetupOptions) {}

  /** The answer to a route of the setup, or undefined when it is not one. */
  async handle({ method, path, body, site, query }: Call): Promise<unknown> {
    switch (`${method} ${path}`) {
      case "GET /setup": return this.state();
      case "GET /setup/key": return { key: this.#sealer.publicKey() };
      case "POST /setup/language": this.#save({ config: { language: matching(body?.language, /^(?:en|fr)$/) } }); return this.state();
      case "GET /setup/home/nearby": return { found: await this.#nearby(query.get("host") ?? "") };
      case "POST /setup/home/check": return { url: await this.#homeAt(body?.url) };
      case "POST /setup/home/sign-in": return this.#startSignIn(await this.#homeAt(body?.url), site);
      case "POST /setup/home/token": await this.#connect(await this.#homeAt(body?.url), secretText(this.#sealer.open(body?.sealed))); return this.state();
      case "POST /setup/metro/key": await this.#metroKey(secretText(this.#sealer.open(body?.sealed))); return this.state();
      case "GET /setup/metro/stops": return { stops: await online(findStops(text(query.get("line")), text(query.get("stop")))) };
      case "GET /setup/metro/directions": return { directions: await this.#directions(query) };
      case "GET /setup/football/teams": return { teams: await online(findTeams(text(query.get("name")))) };
      case "POST /setup/feature": await this.#feature(body ?? {}); return this.state();
    }
    return undefined;
  }

  state() {
    const c = this.o.home.current(), on = features(c, this.o.only), { url, ready, locked } = homeAssistant();
    return {
      language: c.language ?? null, languageLocked: "language" in this.o.home.written(), home: { url, ready, locked },
      features: Object.fromEntries(IDS.map((id) => [id, { on: on[id], locked: this.#locked(id), values: this.#values(id, c) }])),
    };
  }

  #save(change: Change) {
    try { settings.set(change); } catch (e) { console.error(`the settings cannot be saved: ${(e as Error).message}`); throw new UserError("not_saved", 500); }
    this.o.home.changed();
  }

  // --- Home Assistant ------------------------------------------------------------------------------------------------

  async #homeAt(typed: unknown): Promise<string> {
    if (homeAssistant().locked) throw new UserError("locked");
    const r = await findHomeAssistant(text(typed));
    if (!r.ok) throw new UserError(r.error, 400);
    return r.url;
  }

  // Two screens, or an impatient finger: one search is enough for everybody.
  #nearby(host: string) { return (this.#search ??= nearby(host).finally(() => { this.#search = null; })); }

  #startSignIn(url: string, site: string) {
    const state = randomBytes(24).toString("base64url"), client = `${site}/`;
    this.#signIn = { state, url, client, until: Date.now() + SIGN_IN_MS };
    return { page: signInPage(url, client, `${site}/setup/home/back`, state) };
  }

  /** Home Assistant sends the browser back here. Returns what the page has to say: « done » or the name of a problem. */
  async back(query: URLSearchParams): Promise<string> {
    const asked = this.#signIn, code = query.get("code");
    if (!asked || !code || query.get("state") !== asked.state || Date.now() > asked.until || homeAssistant().locked) return "sign_in_expired";
    this.#signIn = null;
    try {
      await this.#connect(asked.url, await tokenFromCode(asked.url, asked.client, code));
      return "done";
    } catch (e) {
      console.warn(`Home Assistant sign-in: ${(e as Error).message}`);
      return e instanceof UserError ? e.code : "sign_in_failed";
    }
  }

  /** The token is always given together with its address: a stored one is never sent to an address typed later. */
  async #connect(url: string, token: string) {
    const r = await checkToken(url, token);
    if (!r.ok) throw new UserError(r.error, 400);
    this.#save({ haUrl: url, secrets: { HA_TOKEN: token } });
    console.log(`Home Assistant is connected: ${url}`);
    await this.o.home.forget();
    this.o.onHome();
  }

  // --- optional features ---------------------------------------------------------------------------------------------

  /** Written by hand on the server: changing it here would have no effect. */
  #locked(id: Id): boolean {
    const file = this.o.home.written(), { only } = this.o;
    const forced = { football: env("FOOTBALL_TEAM_ID"), parcels: env("PARCELS_DB"), proxmox: env("PVE_TOKEN") } as Partial<Record<Id, string>>;
    return id in file || file.features?.[id] !== undefined || !!forced[id] || (!!only && !only.has(id));
  }

  /** What the page shows again. A key or a token is only « there » or not. */
  #values(id: Id, c: Json): Json {
    const v = c[id] ?? {};
    switch (id) {
      case "metro": return { key: !!secret("IDFM_PRIM_KEY"), badge: v.badge ?? "", label: v.label ?? "" };
      case "football": return { name: v.name ?? "" };
      case "proxmox": return { key: !!secret("PVE_TOKEN"), hosts: (v.hosts ?? []).join(", ") };
      case "homelab": return { list: (Array.isArray(v) ? v : []).map((p: any) => ({ label: p.label, target: target(p) })) };
      case "parcels": return { url: v.url ?? "", db: v.db ?? "" };
      case "assistant": return { url: v.url ?? "", prompt: v.prompt ?? "", here: assistantHere() };
    }
  }

  async #metroKey(key: string) {
    if (env("IDFM_PRIM_KEY")) throw new UserError("locked");
    // Any stop will do: only a refused key makes this fail.
    await online(destinations("C01371", "22097", key));
    this.#save({ secrets: { IDFM_PRIM_KEY: key } });
  }

  async #directions(query: URLSearchParams) {
    const line = matching(query.get("line"), /^C\d+$/), quays = text(query.get("quays"), 1000).split(",").filter((q) => /^\d+$/.test(q)).slice(0, 8);
    return online(Promise.all(quays.map(async (quay) => ({ quay, to: await destinations(line, quay, secret("IDFM_PRIM_KEY")) }))));
  }

  async #feature({ id, on, values = {}, sealed }: { id?: Id; on?: unknown; values?: Json; sealed?: unknown }) {
    if (!id || !IDS.includes(id)) throw new UserError("bad_value", 400);
    if (this.#locked(id)) throw new UserError("locked");
    // The settings stay, to be found again the day it is turned on.
    if (on === false) { this.#save({ config: { features: { [id]: false } } }); return; }
    const { config, secrets } = await this.#read(id, values, sealed);
    this.#save({ config: { ...config, features: { [id]: null } }, secrets });
  }

  async #read(id: Id, v: Json, sealed: unknown): Promise<Change> {
    const before = this.o.home.current()[id] ?? {}, kept = Object.keys(v).length === 0;
    // Turned on again without a change.
    if (kept && id !== "assistant") {
      const ready = features({ ...this.o.home.current(), features: {} }, this.o.only)[id];
      if (!ready) throw new UserError("bad_value", 400);
      return {};
    }
    switch (id) {
      case "metro": {
        const mode = MODES[text(v.mode)], badge = text(v.badge, 8);
        // Filters of another platform would hide the trains of this one.
        return { config: { metro: { line: matching(v.line, /^C\d+$/), quay: matching(v.quay, /^\d+$/), badge, label: text(v.label, 60), lineLabel: mode ? `${mode} ${badge}` : null, skipDestination: null, hideDestination: null, stations: null } } };
      }
      case "football": return { config: { football: { teamId: matching(v.teamId, /^\d+$/), name: text(v.name, 60) } } };
      case "proxmox": {
        const list = hosts(v.hosts), same = list.join() === (before.hosts ?? []).join();
        // Without the token typed again, a screen could have it sent to an address of its choice.
        if (!sealed && !(same && secret("PVE_TOKEN"))) throw new UserError("token_needed", 400);
        const token = sealed ? proxmoxToken(this.#sealer.open(sealed)) : secret("PVE_TOKEN");
        const problems = (await Promise.all(list.map((h) => proxmoxProblem(h, token)))).filter(Boolean);
        // One server that answers is enough, the others may be off.
        if (problems.length === list.length) throw new UserError(problems.includes("token_refused") ? "token_refused" : problems[0]!, 400);
        return { config: { proxmox: { hosts: list } }, secrets: { PVE_TOKEN: token } };
      }
      case "homelab": return { config: { homelab: probes(v.list, Array.isArray(before) ? before : []) } };
      case "parcels": {
        if (text(v.url)) return { config: { parcels: { url: origin(v.url), db: null } } };
        const db = resolve(DATA_DIR, matching(v.db, /\S/));
        if (!db.startsWith(`${resolve(DATA_DIR)}/`) || !existsSync(db)) throw new UserError("no_file", 400);
        return { config: { parcels: { db: text(v.db), url: null } } };
      }
      case "assistant": {
        if (text(v.url)) return { config: { assistant: { url: origin(v.url) } } };
        if (!assistantHere()) throw new UserError("no_assistant", 400);
        return { config: { assistant: { url: null, prompt: text(v.prompt, 4000) || null } } };
      }
    }
  }
}

/** A public service that does not answer is not a fault of the server. */
const online = <T>(work: Promise<T>): Promise<T> => work.catch((e) => { throw e instanceof UserError ? e : new UserError("service_unreachable", 502); });
