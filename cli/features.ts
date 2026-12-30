import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { type ConfigFile, type Json, at, isObject } from "./configfile.ts";
import type { EnvFile } from "./envfile.ts";
import { unsupportedValue } from "./envfile.ts";
import { tr } from "./lang.ts";
import { type Stop, destinations, findStops, findTeams, proxmoxProblem } from "./lookups.ts";
import { host } from "./server.ts";
import { c, input, note, say, select, spin } from "./tui.ts";

/** The optional blocks of the frame: what each one needs, when it is on, and how to set it with or without questions. */

type Env = Record<string, string>;
export type Change = { env?: Env; config?: Json };
export type Field = {
  /** NAME for a key of .env, a dotted path for one of config.json. */
  key: string;
  label: string;
  help?: string;
  secret?: boolean;
  optional?: boolean;
  /** Turns the text into the value to write, or throws with what is wrong. */
  read?: (text: string, before: unknown) => unknown;
};
export type Feature = {
  id: string;
  title: string;
  needs: string;
  fields: Field[];
  ready: (env: Env, config: Json) => boolean;
  /** What to write besides the fields when it is turned on. */
  also?: Json;
  ask: (env: Env, config: Json) => Promise<Change | undefined>;
};

const isEnv = (key: string) => /^[A-Z_]+$/.test(key);
const has = (config: Json, path: string) => { const v = at(config, path.split(".")); return Array.isArray(v) ? v.length > 0 : v != null && v !== ""; };
const text = (config: Json, path: string) => { const v = at(config, path.split(".")); return typeof v === "string" || typeof v === "number" ? String(v) : ""; };

const HOST = /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*$/i;
const must = (ok: boolean, message: string) => { if (!ok) throw new Error(message); };
const pattern = (re: RegExp, example: string) => (v: string) => { must(re.test(v), tr(`it should look like ${example}`, `la forme attendue est ${example}`)); return v; };
const split = (v: string) => v.split(",").map((x) => x.trim()).filter(Boolean);
const readUrl = (v: string) => { must(/^https?:\/\/[^\s/]+/.test(v) && URL.canParse(v), tr("it should look like http://192.0.2.10:8787", "la forme attendue est http://192.0.2.10:8787")); return new URL(v).origin; };

export function readHosts(v: string): string[] {
  const list = split(v);
  must(list.length > 0 && list.every((h) => HOST.test(h.replace(/:\d{1,5}$/, ""))), tr("one or more addresses separated by commas", "une ou plusieurs adresses séparées par des virgules"));
  return list;
}

export type Check = { id: string; label: string; host?: string; port?: number; url?: string };

/** `NAS=192.0.2.20:5000, Website=https://example.org`. A check that was there keeps its id, its history depends on it. */
export function readChecks(v: string, before: unknown = []): Check[] {
  const known: Check[] = Array.isArray(before) ? before.filter(isObject) as Check[] : [];
  const out: Check[] = [];
  for (const item of split(v)) {
    const [, label = "", target = ""] = /^([^=]+?)\s*=\s*(.+)$/.exec(item) ?? [];
    const tcp = /^([^:/\s]+):(\d{1,5})$/.exec(target);
    must(!!label && (/^https?:\/\/[^\s/]+/.test(target) || (!!tcp && HOST.test(tcp[1]!) && +tcp[2]! > 0 && +tcp[2]! < 65536)),
      tr(`"${item}": it should look like NAS=192.0.2.20:5000 or Website=https://example.org`, `« ${item} » : la forme attendue est NAS=192.0.2.20:5000 ou Site=https://example.org`));
    const slug = label.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "check";
    let id = known.find((k) => k.label === label)?.id ?? slug;
    for (let n = 2; out.some((o) => o.id === id); n++) id = `${slug}-${n}`;
    out.push({ id, label, ...(tcp ? { host: tcp[1]!, port: +tcp[2]! } : { url: target }) });
  }
  must(out.length > 0, tr("at least one check is needed", "il faut au moins un contrôle"));
  return out;
}

export const showCheck = (k: Check) => `${k.label}=${k.url ?? `${k.host}:${k.port}`}`;

/** The server sees the data folder as /data: a path of the computer means nothing to it. */
export function readDatabase(v: string): string {
  const inside = resolve("/data", v);
  if (inside.startsWith("/data/")) {
    must(existsSync(join(host.home, inside)), tr(`${host.homeShown}${inside} does not exist: copy the file there first`, `${host.homeShown}${inside} n'existe pas : copies-y d'abord le fichier`));
  }
  return v;
}

const secretRule = (v: string) => { const bad = unsupportedValue(v); must(!bad, bad ?? ""); };
const PVE_TOKEN = /^[^\s@!=]+@[^\s@!=]+![^\s@!=]+=[0-9a-f-]{36}$/i;

/** `validate` of a text field, from the function that reads it. */
const problem = (read: (v: string) => unknown) => (v: string) => { try { read(v); return undefined; } catch (e) { return (e as Error).message; } };

async function askMetro(env: Env, config: Json): Promise<Change | undefined> {
  say(tr("The key is free: create an account on https://prim.iledefrance-mobilites.fr, then « My authentication tokens ».", "La clé est gratuite : crée un compte sur https://prim.iledefrance-mobilites.fr, puis « Mes jetons d'authentification »."));
  const key = await input(tr("API key", "Clé d'API"), { secret: true, initial: env.IDFM_PRIM_KEY, validate: unsupportedValue });
  if (key === undefined) return;
  const badge = await input(tr("Line", "Ligne"), { initial: text(config, "metro.badge"), placeholder: "1", help: tr("As written on the maps: 1, 14, A, T3a…", "Comme sur les plans : 1, 14, A, T3a…") });
  if (badge === undefined) return;
  const stop = await input(tr("Stop", "Arrêt"), { placeholder: "Bastille" });
  if (stop === undefined) return;
  const stops = await spin(tr("Looking for the stop", "Recherche de l'arrêt"), findStops(badge, stop), (l) => tr(`${l.length} stop(s) found`, `${l.length} arrêt(s) trouvé(s)`));
  if (!stops.length) { note(tr("No such stop on this line: check the name.", "Aucun arrêt de ce nom sur cette ligne : vérifie le nom."), "warn"); return; }
  const chosen = stops.length === 1 ? stops[0] : await select(tr("Which stop?", "Quel arrêt ?"), stops.slice(0, 12).map((s) => ({ label: s.name, value: s, hint: `${s.mode} ${s.badge}, ${s.town}` })));
  if (!chosen) return;
  return askPlatform(chosen, key, config);
}

const MODES: Record<string, string> = { Metro: "Métro", RapidTransit: "RER", LocalTrain: "Ligne", Tramway: "Tramway" };

async function askPlatform(stop: Stop, key: string, config: Json): Promise<Change | undefined> {
  const platforms = await spin(tr("Asking where the next trains go", "Recherche de la direction des prochains passages"),
    Promise.all(stop.quays.map(async (quay) => ({ quay, to: await destinations(stop.line, quay, key) }))), () => tr("Key accepted", "Clé acceptée"));
  if (platforms.every((p) => !p.to.length)) note(tr("No train is announced now, so the directions are unknown: choose one, and come back during the day if it is the wrong one.", "Aucun passage n'est annoncé maintenant, les directions sont donc inconnues : choisis, et reviens en journée si ce n'est pas la bonne."), "warn");
  const pick = await select(tr("Which direction?", "Quelle direction ?"), platforms.map((p) => ({
    label: p.to.length ? tr(`towards ${p.to.join(", ")}`, `vers ${p.to.join(", ")}`) : tr(`platform ${p.quay}`, `quai ${p.quay}`), value: p,
  })));
  if (!pick) return;
  const label = await input(tr("Title on the frame", "Titre sur le cadre"), { initial: pick.to.length ? `${stop.name} → ${pick.to[0]}` : stop.name });
  if (label === undefined) return;
  // Filters written by hand for another platform would hide the trains of this one.
  const same = text(config, "metro.quay").includes(pick.quay);
  const filters = same ? {} : { skipDestination: undefined, hideDestination: undefined, stations: undefined, lineLabel: MODES[stop.mode] && `${MODES[stop.mode]} ${stop.badge}` };
  return { env: { IDFM_PRIM_KEY: key }, config: { metro: { line: stop.line, quay: pick.quay, badge: stop.badge, label, ...filters } } };
}

async function askFootball(_env: Env, config: Json): Promise<Change | undefined> {
  const name = await input(tr("Team", "Équipe"), { initial: text(config, "football.name"), placeholder: "Real Madrid" });
  if (name === undefined) return;
  const teams = await spin(tr("Looking for the team", "Recherche de l'équipe"), findTeams(name), (l) => tr(`${l.length} team(s) found`, `${l.length} équipe(s) trouvée(s)`));
  if (!teams.length) { note(tr("No team has this name.", "Aucune équipe ne porte ce nom."), "warn"); return; }
  const team = await select(tr("Which one?", "Laquelle ?"), teams.map((t) => ({ label: t.name, value: t, hint: t.league })));
  return team && { config: { football: { teamId: team.id, name: team.name } } };
}

async function askProxmox(env: Env, config: Json): Promise<Change | undefined> {
  say(tr(
    "In Proxmox: Datacenter › Permissions › API Tokens. Give the token the role PVEAuditor on « / »: it can read everything and change nothing.",
    "Dans Proxmox : Datacenter › Permissions › API Tokens. Donne au jeton le rôle PVEAuditor sur « / » : il lit tout et ne change rien."));
  const hosts = await input(tr("Addresses of the servers", "Adresses des serveurs"), {
    initial: (at(config, ["proxmox", "hosts"]) as string[] | undefined)?.join(", "), placeholder: "192.0.2.20, 192.0.2.21",
    help: tr("Of the same cluster, separated by commas.", "Du même cluster, séparées par des virgules."), validate: problem(readHosts) });
  if (hosts === undefined) return;
  for (;;) {
    const token = await input(tr("Token", "Jeton"), { secret: true, initial: env.PVE_TOKEN, help: "cadre@pve!frame=xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx", validate: problem(pattern(PVE_TOKEN, "user@realm!name=uuid")) });
    if (token === undefined) return;
    const problems = (await spin(tr("Checking the token", "Vérification du jeton"), Promise.all(readHosts(hosts).map((h) => proxmoxProblem(h, token))), () => tr("Checked", "Vérifié"))).filter(Boolean);
    for (const p of problems) note(p!, "warn");
    // One server that answers is enough, the others may be off.
    if (problems.length < readHosts(hosts).length) return { env: { PVE_TOKEN: token }, config: { proxmox: { hosts: readHosts(hosts) } } };
    const again = await select(tr("No server accepted the token.", "Aucun serveur n'a accepté le jeton."), [
      { label: tr("Type it again", "Le retaper"), value: true }, { label: tr("Cancel", "Annuler"), value: false }]);
    if (!again) return;
  }
}

async function askHomelab(_env: Env, config: Json): Promise<Change | undefined> {
  const before = at(config, ["homelab"]);
  say(tr("A card appears on the frame when one of these stops answering.", "Une carte apparaît sur le cadre quand l'un d'eux ne répond plus."));
  const list = await input(tr("What to watch", "Ce qu'il faut surveiller"), {
    initial: Array.isArray(before) ? (before as Check[]).map(showCheck).join(", ") : "", placeholder: "NAS=192.0.2.20:5000, Site=https://example.org",
    help: tr("Name=address:port or Name=https://…, separated by commas.", "Nom=adresse:port ou Nom=https://…, séparés par des virgules."), validate: problem(readChecks) });
  return list === undefined ? undefined : { config: { homelab: readChecks(list, before) } };
}

async function askWhere(question: string, here: { label: string; disabled?: string }, before: string): Promise<{ here: true } | { url: string } | undefined> {
  const where = await select(question, [
    { ...here, value: "here" }, { label: tr("On another server", "Sur un autre serveur"), value: "elsewhere", hint: before }], { initial: before || here.disabled ? 1 : 0 });
  if (!where) return undefined;
  if (where === "here") return { here: true };
  const url = await input(tr("Its address", "Son adresse"), { initial: before, placeholder: "http://192.0.2.30:8787", validate: problem(readUrl) });
  return url === undefined ? undefined : { url: readUrl(url) };
}

async function askParcels(_env: Env, config: Json): Promise<Change | undefined> {
  const where = await askWhere(tr("Where is the database of the parcels?", "Où est la base des colis ?"), { label: tr("A file on this machine", "Un fichier sur cette machine") }, text(config, "parcels.url"));
  if (!where) return;
  if ("url" in where) return { config: { parcels: { url: where.url, db: undefined } } };
  const db = await input(tr("SQLite file", "Fichier SQLite"), { initial: text(config, "parcels.db"), placeholder: "parcels.db", validate: problem(readDatabase),
    help: tr(`A path inside ${host.homeShown}/data, the only folder the server sees.`, `Un chemin dans ${host.homeShown}/data, le seul dossier que le serveur voit.`) });
  return db === undefined ? undefined : { config: { parcels: { db, url: undefined } } };
}

const claudeHere = (env: Env) => !!Bun.which(env.CLAUDE_BIN || "claude");

async function askAssistant(env: Env, config: Json): Promise<Change | undefined> {
  say(tr("Questions asked on the frame are answered by the claude command, which can read and control the house.", "Aux questions posées sur le cadre, c'est la commande claude qui répond : elle peut lire et piloter la maison."));
  const where = await askWhere(tr("Where does it run?", "Où tourne-t-elle ?"), {
    label: tr("On this server", "Sur ce serveur"), disabled: claudeHere(env) ? undefined : tr("the image has no claude command", "l'image n'a pas la commande claude") }, text(config, "assistant.url"));
  if (!where) return;
  if ("url" in where) return { config: { assistant: { url: where.url } } };
  const prompt = await input(tr("What it should know about the house", "Ce qu'elle doit savoir de la maison"), { initial: text(config, "assistant.prompt"), optional: true });
  return prompt === undefined ? undefined : { config: { assistant: { url: undefined, prompt: prompt || undefined } } };
}

export const features = (): Feature[] => [
  {
    id: "metro", title: tr("Next trains (Ile-de-France)", "Prochains métros (Île-de-France)"), needs: tr("a free API key, a line and a stop", "une clé d'API gratuite, une ligne et un arrêt"),
    fields: [
      { key: "IDFM_PRIM_KEY", label: tr("API key of prim.iledefrance-mobilites.fr", "clé d'API de prim.iledefrance-mobilites.fr"), secret: true },
      { key: "metro.line", label: tr("line id, C01371 for metro 1", "identifiant de ligne, C01371 pour le métro 1"), read: pattern(/^C\d+$/, "C01371") },
      { key: "metro.quay", label: tr("platform id", "identifiant du quai"), read: pattern(/^\d+$/, "22097") },
      { key: "metro.badge", label: tr("number shown in the circle", "numéro affiché dans la pastille"), optional: true },
      { key: "metro.label", label: tr("title on the frame", "titre sur le cadre"), optional: true },
    ],
    ready: (env, config) => !!env.IDFM_PRIM_KEY && has(config, "metro.line") && has(config, "metro.quay"), ask: askMetro,
  },
  {
    id: "football", title: tr("Football team", "Équipe de football"), needs: tr("the name of a team", "le nom d'une équipe"),
    fields: [
      { key: "football.teamId", label: tr("team number on espn.com", "numéro de l'équipe sur espn.com"), read: pattern(/^\d+$/, "86") },
      { key: "football.name", label: tr("name shown", "nom affiché") },
    ],
    ready: (env, config) => !!env.FOOTBALL_TEAM_ID || has(config, "football.teamId"), ask: askFootball,
  },
  {
    id: "proxmox", title: tr("Proxmox servers", "Serveurs Proxmox"), needs: tr("a read-only API token", "un jeton d'API en lecture seule"),
    fields: [
      { key: "PVE_TOKEN", label: tr("token with the role PVEAuditor", "jeton avec le rôle PVEAuditor"), help: "user@realm!name=uuid", secret: true, read: pattern(PVE_TOKEN, "user@realm!name=uuid") },
      { key: "proxmox.hosts", label: tr("addresses, separated by commas", "adresses, séparées par des virgules"), read: readHosts },
    ],
    ready: (env, config) => !!env.PVE_TOKEN && has(config, "proxmox.hosts"), ask: askProxmox,
  },
  {
    id: "homelab", title: tr("Machines and sites to watch", "Machines et sites à surveiller"), needs: tr("their addresses", "leurs adresses"),
    fields: [{ key: "homelab", label: tr("Name=address:port or Name=https://…, separated by commas", "Nom=adresse:port ou Nom=https://…, séparés par des virgules"), read: readChecks }],
    ready: (_env, config) => has(config, "homelab"), ask: askHomelab,
  },
  {
    id: "parcels", title: tr("Parcels", "Colis"), needs: tr("a SQLite database of parcels, or another server that has one", "une base SQLite de colis, ou un autre serveur qui en a une"),
    fields: [
      { key: "parcels.db", label: tr("SQLite file, inside the data folder", "fichier SQLite, dans le dossier data"), optional: true, read: readDatabase },
      { key: "parcels.url", label: tr("address of another server", "adresse d'un autre serveur"), optional: true, read: readUrl },
    ],
    ready: (env, config) => !!env.PARCELS_DB || has(config, "parcels.db") || has(config, "parcels.url"), ask: askParcels,
  },
  {
    id: "assistant", title: tr("Assistant", "Assistant"), needs: tr("the claude command in the image, or another server that has it", "la commande claude dans l'image, ou un autre serveur qui l'a"),
    fields: [
      { key: "assistant.url", label: tr("address of another server", "adresse d'un autre serveur"), optional: true, read: readUrl },
      { key: "assistant.prompt", label: tr("what it should know about the house", "ce qu'il doit savoir de la maison"), optional: true },
    ],
    // Its presence in config.json is what turns it on: it can act on the house.
    also: { assistant: {} },
    ready: (env, config) => isObject(at(config, ["assistant"])) && (has(config, "assistant.url") || claudeHere(env)), ask: askAssistant,
  },
];

/** As the server decides it: everything it needs is there, and nobody turned it off. */
export function isOn(f: Feature, env: Env, config: Json): boolean {
  if (at(config, ["features", f.id]) === false) return false;
  if (env.FEATURES && !listed(env, f.id) && !has(config, `${f.id}.url`)) return false;
  return f.ready(env, config);
}

const ALIASES: Record<string, string> = { agent: "assistant", colis: "parcels" };
const listed = (env: Env, id: string) => split(env.FEATURES ?? "").some((x) => (ALIASES[x] ?? x) === id);

/** The change asked by `KEY=VALUE` arguments; a value of `-` comes from `secret`, so that no key is on a command line. */
export function changeFrom(f: Feature, env: Env, config: Json, pairs: string[], secret: () => string): Change {
  const given = new Map<string, string>();
  for (const p of pairs) {
    const eq = p.indexOf("=");
    if (eq < 1) throw new Error(tr(`expected KEY=VALUE, got "${p}"`, `CLÉ=VALEUR attendu au lieu de « ${p} »`));
    given.set(p.slice(0, eq), p.slice(eq + 1));
  }
  for (const key of given.keys()) if (!f.fields.some((x) => x.key === key)) throw new Error(tr(`${f.id} has no ${key}`, `${f.id} n'a pas de ${key}`));
  const change = { env: {} as Env, config: {} as Json };
  for (const field of f.fields) {
    let value = given.get(field.key);
    const before = isEnv(field.key) ? env[field.key] : at(config, field.key.split("."));
    if (value === undefined || value === "") {
      if (!field.optional && !before) throw new Error(tr(`${field.key} is needed (${field.label})`, `${field.key} est nécessaire (${field.label})`));
      continue;
    }
    if (field.secret) {
      if (value !== "-") throw new Error(tr(`${field.key} is a secret: write ${field.key}=- and give the value on standard input`, `${field.key} est un secret : écris ${field.key}=- et donne la valeur sur l'entrée standard`));
      value = secret();
      must(!!value, tr(`${field.key}: nothing came on standard input`, `${field.key} : rien n'est arrivé sur l'entrée standard`));
      secretRule(value);
    }
    let read: unknown = value;
    try { read = field.read ? field.read(value, before) : value; } catch (e) { throw new Error(`${field.key}: ${(e as Error).message}`); }
    if (isEnv(field.key)) change.env[field.key] = String(read);
    else put(change.config, field.key.split("."), read);
  }
  if (f.id === "parcels" && !given.size && !f.ready(env, config)) throw new Error(tr("parcels needs parcels.db or parcels.url", "parcels demande parcels.db ou parcels.url"));
  return change;
}

function put(target: Json, path: string[], value: unknown): void {
  const [key, ...rest] = path as [string, ...string[]];
  if (!rest.length) target[key] = value;
  else put((target[key] ??= {}) as Json, rest, value);
}

export function turnOn(f: Feature, change: Change, env: EnvFile, config: ConfigFile): void {
  const before = env.read();
  const extra: Env = before.FEATURES && !listed(before, f.id) ? { FEATURES: `${before.FEATURES},${f.id}` } : {};
  // config.json first: it is the one that can be refused, when it is broken.
  config.apply({ ...f.also, ...change.config, features: { [f.id]: undefined } });
  const values = { ...change.env, ...extra };
  if (Object.keys(values).length) env.set(values);
}

/** Its settings stay, to be found again the day it is turned on. */
export function turnOff(f: Feature, config: ConfigFile): void {
  config.apply({ features: { [f.id]: false } });
}

export const describe = (f: Feature, on: boolean) => `${on ? c.green(tr("on", "activé")) : c.dim(tr("off", "désactivé"))}  ${c.dim(f.needs)}`;
