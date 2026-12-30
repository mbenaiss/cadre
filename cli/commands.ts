import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ConfigFile } from "./configfile.ts";
import { EnvFile } from "./envfile.ts";
import { changeFrom, features, isOn, turnOff, turnOn } from "./features.ts";
import { HANDOFF } from "./handoff.ts";
import { type HaError, checkToken, explain, findHomeAssistant } from "./homeassistant.ts";
import { tr } from "./lang.ts";
import { type House, type Icloud, Server, count, host, pageUrl, refusal } from "./server.ts";
import { c } from "./tui.ts";

/** What the commands do without a question, for scripts and for the screens of main.ts. */

export const envFile = new EnvFile(join(host.home, ".env"));
export const configFile = new ConfigFile(join(host.home, "data/config.json"));
export const APK_URL = "https://github.com/mbenaiss/cadre/releases/latest";

/** A failure with what to do about it. */
export class Failure extends Error {
  constructor(message: string, readonly fix?: string) { super(message); }
}

export type Status = {
  service: { state: "running" | "stopped" | "absent"; answers: boolean; version: string | null; image: string | null };
  address: string | null;
  homeAssistant: { url: string | null; ok: boolean; error: HaError | null; version: string | null };
  /** null when the server does not answer. */
  found: House | null;
  features: { id: string; on: boolean }[];
  /** null: unknown, no screen has reported to the server since it started. */
  frame: { paired: boolean | null; lastSeen: string | null };
  icloud: Icloud | null;
  configProblems: string[];
};

/** From the server, else from the label of its image; null when neither says it. */
export const version = async (server?: Server) => (await server?.health())?.version || process.env.CADRE_VERSION || null;

export async function homeAssistantState(env: Record<string, string>): Promise<Status["homeAssistant"]> {
  const url = env.HA_URL || null;
  if (!url || !env.HA_TOKEN) return { url, ok: false, error: "not_set", version: null };
  const found = await findHomeAssistant(url);
  const r = found.ok ? await checkToken(found.url, env.HA_TOKEN) : found;
  return r.ok ? { url, ok: true, error: null, version: r.version ?? null } : { url, ok: false, error: r.error, version: null };
}

export async function status(): Promise<Status> {
  const env = envFile.read(), server = new Server(env);
  let own = {};
  try { own = configFile.read(); } catch { /* listed in configProblems */ }
  const up = !!(await server.health())?.ok;
  const [ha, config, icloud, frame] = await Promise.all([
    homeAssistantState(env), up ? server.config() : null, up ? server.icloud() : null, up ? server.frame() : null]);
  const live = config?.ok ? config.data.features as Record<string, boolean> | undefined : undefined;
  const seen = frame?.ok ? frame.data.at : null;
  return {
    service: { state: host.service, answers: up, version: await version(up ? server : undefined), image: host.image },
    address: pageUrl(env),
    homeAssistant: ha,
    found: config?.ok ? count(config.data) : null,
    features: features().map((f) => ({ id: f.id, on: live?.[f.id] ?? isOn(f, env, own) })),
    frame: { paired: frame?.ok ? !!seen : null, lastSeen: seen },
    // The account is left out: even masked, it is nobody else's business in a script's output.
    icloud: icloud?.ok ? { state: icloud.data.state, syncedAt: icloud.data.syncedAt ?? null } : null,
    configProblems: configFile.problems(),
  };
}

export const houseLine = (h: House) => [
  tr(`${h.rooms} room(s)`, `${h.rooms} pièce(s)`), tr(`${h.lights} light(s)`, `${h.lights} lumière(s)`), tr(`${h.calendars} calendar(s)`, `${h.calendars} agenda(s)`),
  tr(`${h.sensors} sensor(s)`, `${h.sensors} capteur(s)`), tr(`${h.players} music player(s)`, `${h.players} lecteur(s) de musique`)].join(", ");

const icloudText = (s: Icloud | null) => {
  if (!s) return c.dim("?");
  if (s.state === "login_required") return c.dim(tr("not connected (from the photo settings of the frame)", "non connecté (dans les réglages photo du cadre)"));
  const state = ICLOUD_STATES[s.state] ?? s.state;
  return s.syncedAt ? `${state}, ${tr("last sync", "dernière synchronisation")} ${s.syncedAt}` : state;
};

const ICLOUD_STATES: Record<string, string> = {
  ok: tr("up to date", "à jour"), syncing: tr("copying the photos", "copie des photos en cours"), starting: tr("starting", "démarre"), no_album: tr("no album chosen yet (photo settings of the frame)", "aucun album choisi (réglages photo du cadre)"),
  album_missing: tr("the chosen albums no longer exist", "les albums choisis n'existent plus"), code_required: tr("Apple waits for its code (on the frame)", "Apple attend son code (sur le cadre)"), locked: tr("waits for the frame", "attend le cadre"),
  offline: tr("iCloud does not answer", "iCloud ne répond pas"), indexing: tr("Apple is preparing the library", "Apple prépare la photothèque"), error: tr("the last copy failed (cadre logs)", "la dernière copie a échoué (cadre logs)"),
};

export function statusText(s: Status): string {
  const row = (name: string, value: string) => `  ${c.dim(name.padEnd(16))} ${value}`;
  const state = {
    running: s.service.answers ? c.green(tr("running", "en marche")) : c.yellow(tr("starting, or not answering (cadre logs)", "démarre, ou ne répond pas (cadre logs)")),
    stopped: c.red(tr("stopped (cadre restart)", "arrêté (cadre restart)")), absent: c.red(tr("not started (cadre setup)", "jamais démarré (cadre setup)")),
  }[s.service.state];
  const on = features().filter((f) => s.features.find((x) => x.id === f.id)?.on);
  const ha = s.homeAssistant;
  return [
    row(tr("Server", "Serveur"), `${state}${s.service.version ? c.dim(`  ${tr("version", "version")} ${s.service.version}`) : ""}`),
    row(tr("Address", "Adresse"), s.address ?? c.dim("?")),
    row("Home Assistant", ha.ok ? `${c.green("ok")}  ${ha.url}${c.dim(`  ${ha.version ?? ""}`)}` : c.red(explain({ ok: false, error: ha.error!, url: ha.url ?? "" }))),
    row(tr("Found", "Trouvé"), s.found ? houseLine(s.found) : c.dim("?")),
    row(tr("Features", "Fonctions"), on.length ? on.map((f) => f.title).join(", ") : c.dim(tr("none (cadre features)", "aucune (cadre features)"))),
    row(tr("Screen", "Écran"), s.frame.lastSeen ? `${c.green(tr("connected", "connecté"))}, ${tr("last seen", "vu")} ${s.frame.lastSeen}` : c.dim(tr("none yet (cadre pair)", "aucun pour l'instant (cadre pair)"))),
    row("iCloud", icloudText(s.icloud)),
    ...s.configProblems.map((p) => row("config.json", c.yellow(p))),
  ].join("\n");
}

export type Pair = { code: string; validMinutes: number; address: string | null; apk: string };

export async function pair(): Promise<Pair> {
  const env = envFile.read();
  const r = await new Server(env).newCode();
  if (!r.ok) throw new Failure(refusal(r.status), host.service === "running" ? undefined : "cadre restart");
  return { code: r.data.code, validMinutes: r.data.validMinutes, address: pageUrl(env), apk: APK_URL };
}

export function pairText(p: Pair): string {
  const code = `${p.code.slice(0, 3)} ${p.code.slice(3)}`;
  const address = p.address ?? tr("http://<address of this machine>:8787", "http://<adresse de cette machine>:8787");
  const label = (text: string) => text.padEnd(24);
  return [
    tr("On the tablet, connected to the same network:", "Sur la tablette, reliée au même réseau :"),
    `  1. ${label(tr("install the application", "installe l'application"))} ${c.cyan(p.apk)}`,
    `     ${c.dim(tr("(or simply open the address below in a browser)", "(ou ouvre simplement l'adresse ci-dessous dans un navigateur)"))}`,
    `  2. ${label(tr("server address", "adresse du serveur"))} ${c.cyan(address)}`,
    `  3. ${label("code")} ${c.bold(c.green(code))}  ${c.dim(tr(`valid ${p.validMinutes} minutes`, `valable ${p.validMinutes} minutes`))}`,
    c.dim(tr("Another code later: cadre pair", "Un autre code plus tard : cadre pair")),
  ].join("\n");
}

/** The first line of the standard input: a secret given by a script. */
export const secretFromStdin = () => readFileSync(0, "utf8").split(/\r?\n/)[0]!.trim();

export async function saveHomeAssistant(url: string, token: string): Promise<{ name?: string; version?: string }> {
  const found = await findHomeAssistant(url);
  const r = found.ok ? await checkToken(found.url, token) : found;
  if (!r.ok) throw new Failure(explain(r));
  writeHomeAssistant(r.url, token, r.timeZone);
  return r;
}

export function writeHomeAssistant(url: string, token: string, timeZone?: string): void {
  const before = envFile.read();
  envFile.set({ HA_URL: url, HA_TOKEN: token, ...(timeZone && !before.TZ ? { TZ: timeZone } : {}) });
}

export function featureList() {
  const env = envFile.read(), config = configFile.read();
  return features().map((f) => ({
    id: f.id, title: f.title, on: isOn(f, env, config), needs: f.needs,
    fields: f.fields.map((x) => ({ key: x.key, label: x.label, secret: !!x.secret, optional: !!x.optional })),
  }));
}

/** `cadre features on|off <id>`. Returns the code by which the host starts the server again. */
export function setFeature(action: string, id: string | undefined, pairs: string[]): { result: { id: string; on: boolean }; code: number } {
  const f = features().find((x) => x.id === id);
  if (!f) throw new Failure(tr(`no feature "${id ?? ""}"`, `aucune fonction « ${id ?? ""} »`), "cadre features");
  if (action === "off") turnOff(f, configFile);
  else turnOn(f, changeFrom(f, envFile.read(), configFile.read(), pairs, secretFromStdin), envFile, configFile);
  return { result: { id: f.id, on: isOn(f, envFile.read(), configFile.read()) }, code: HANDOFF.apply };
}

export async function config() {
  const problems = configFile.problems();
  const server = new Server(envFile.read());
  const r = (await server.health())?.ok ? await server.config() : null;
  return { file: `${host.homeShown}/data/config.json`, exists: existsSync(configFile.path), problems, config: r?.ok ? r.data : null };
}
