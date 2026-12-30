import { type Status, Failure, config, configFile, envFile, featureList, houseLine, pair, pairText, saveHomeAssistant, secretFromStdin, setFeature, status, statusText, version, writeHomeAssistant } from "./commands.ts";
import { type Feature, describe, features, isOn, turnOff, turnOn } from "./features.ts";
import { HANDOFF, type HostAction } from "./handoff.ts";
import { checkToken, explain, findHomeAssistant } from "./homeassistant.ts";
import { tr } from "./lang.ts";
import { Server, count, host, refusal } from "./server.ts";
import { banner, c, input, interactive, flush, messagesToStderr, note, print, releaseTerminal, say, select, spin, step } from "./tui.ts";

/**
 * The part of the `cadre` command that asks, checks and prints, run in a container by the host script (cli/cadre), which
 * is the one that drives Docker. It returns one of the codes of handoff.ts when the host has to act.
 */

const STEPS = 3;
/** Leaving a question of the setup with Esc: nothing more to do, and nothing went wrong. */
const LEFT = 1;

// --- setup, step 1: Home Assistant ------------------------------------------------------------------------------------

async function askAddress(): Promise<string | undefined> {
  const now = envFile.read().HA_URL;
  const seen = host.resolved["homeassistant.local"];
  let initial = now || (seen ? `http://${seen}:8123` : "");
  if (!now && seen) note(tr(`Found on your network: homeassistant.local, at ${seen}.`, `Trouvé sur ton réseau : homeassistant.local, à l'adresse ${seen}.`), "ok");
  for (;;) {
    const typed = await input(tr("Address of Home Assistant", "Adresse de Home Assistant"), {
      initial, placeholder: "http://192.0.2.10:8123", help: tr("The one you open in a browser at home.", "Celle que tu ouvres dans un navigateur à la maison.") });
    if (typed === undefined) return undefined;
    const r = await spin(tr("Looking for Home Assistant", "Recherche de Home Assistant"), findHomeAssistant(typed), (x) => (x.ok ? tr(`Home Assistant answers at ${x.url}`, `Home Assistant répond à ${x.url}`) : tr("Checked", "Vérifié")));
    if (r.ok) return r.url;
    note(explain(r), "warn");
    initial = typed;
    const other = r.error === "local_name" ? host.resolved[new URL(r.url).hostname] : r.error === "this_machine" ? host.addresses[0] : undefined;
    if (other) {
      const port = new URL(r.url).port || "8123";
      initial = `http://${other}:${port}`;
      note(tr(`On your network, this is ${other}: press Enter to try it.`, `Sur ton réseau, c'est ${other} : Entrée pour l'essayer.`), "ok");
    }
  }
}

async function homeStep(): Promise<number> {
  for (;;) {
    const url = await askAddress();
    if (url === undefined) return LEFT;
    say();
    say(tr("The server needs a token, a key that you create in Home Assistant:", "Le serveur a besoin d'un jeton, une clé que tu crées dans Home Assistant :"));
    say(`  1. ${tr("open", "ouvre")} ${c.cyan(`${url}/profile/security`)}`);
    say(`  2. ${tr("at the bottom, « Long-lived access tokens », « Create token », name it Cadre", "tout en bas, « Jetons d'accès de longue durée », « Créer un jeton », nomme-le Cadre")}`);
    say(`  3. ${tr("copy it here: Home Assistant shows it only once", "copie-le ici : Home Assistant ne le montre qu'une fois")}`);
    say();
    for (;;) {
      const before = envFile.read();
      const token = await input(tr("Token", "Jeton"), { secret: true, initial: before.HA_TOKEN, validate: (v) => (/^[\w.-]+$/.test(v) ? undefined : tr("A token has only letters, digits, dots, dashes and underscores.", "Un jeton n'a que des lettres, des chiffres, des points et des tirets.")) });
      if (token === undefined) break;
      const r = await spin(tr("Checking the token", "Vérification du jeton"), checkToken(url, token), (x) => (x.ok ? tr(`Connected to « ${x.name ?? "Home Assistant"} », version ${x.version}`, `Connecté à « ${x.name ?? "Home Assistant"} », version ${x.version}`) : tr("Checked", "Vérifié")));
      if (r.ok) {
        writeHomeAssistant(r.url, token, r.timeZone);
        note(tr(`Kept in ${host.homeShown}/.env, readable by you only.`, `Gardé dans ${host.homeShown}/.env, lisible par toi seul.`), "ok");
        return 0;
      }
      note(explain(r), "warn");
    }
  }
}

async function setupHome(args: string[]): Promise<number> {
  const at = args.findIndex((a) => a === "--ha-url" || a.startsWith("--ha-url="));
  const given = at < 0 ? undefined : args[at]!.includes("=") ? args[at]!.slice("--ha-url=".length) : args[at + 1];
  if (at >= 0 || args.includes("--token-stdin") || args.includes("--yes")) {
    const before = envFile.read();
    const token = args.includes("--token-stdin") ? secretFromStdin() : before.HA_TOKEN ?? "";
    if (!token) throw new Failure(tr("no token", "pas de jeton"), "cadre setup --ha-url http://192.0.2.10:8123 --token-stdin < token-file");
    let url = given ?? before.HA_URL ?? "";
    const local = host.resolved[/^(?:https?:\/\/)?([^/:]+)/i.exec(url)?.[1] ?? ""];
    // Said, because the address written is not the one that was given.
    if (local && !(await findHomeAssistant(url)).ok) { url = url.replace(/^((?:https?:\/\/)?)[^/:]+/i, `$1${local}`); note(tr(`using the address ${local}`, `adresse utilisée : ${local}`)); }
    const r = await saveHomeAssistant(url, token);
    note(tr(`Connected to « ${r.name ?? "Home Assistant"} », version ${r.version}`, `Connecté à « ${r.name ?? "Home Assistant"} », version ${r.version}`), "ok");
    return 0;
  }
  banner("Cadre", tr("Three steps. Esc goes back, Ctrl-C leaves: what is done stays done.", "Trois étapes. Esc revient en arrière, Ctrl-C quitte : ce qui est fait reste fait."));
  step(0, STEPS, "Home Assistant");
  const code = await homeStep();
  // The host script starts the server right after: its output belongs to the second step.
  if (code === 0) step(1, STEPS, tr("Server", "Serveur"));
  return code;
}

// --- setup, steps 2 and 3: the house, the frame -----------------------------------------------------------------------

async function showHouse(): Promise<void> {
  const server = new Server(envFile.read());
  await spin(tr("Waiting for the server", "Attente du serveur"), server.waitHealthy(), () => tr("The server answers", "Le serveur répond"));
  const r = await spin(tr("Reading your house", "Lecture de ta maison"), server.config(), () => tr("Your house", "Ta maison"));
  if (!r.ok) { note(refusal(r.status), "error"); return; }
  const h = count(r.data);
  if (!Object.values(h).some(Boolean)) {
    note(tr("Nothing was found yet. If Home Assistant has just started, run cadre status in a minute.", "Rien n'a été trouvé pour l'instant. Si Home Assistant vient de démarrer, lance cadre status dans une minute."), "warn");
    return;
  }
  say(houseLine(h));
  const rooms = (r.data.rooms as { name?: string }[] | undefined ?? []).map((x) => x?.name).filter(Boolean);
  if (rooms.length) say(c.dim(rooms.join(", ")));
  else note(tr("No room: a room needs an area in Home Assistant, with a temperature sensor in it.", "Aucune pièce : il faut une pièce dans Home Assistant, avec un capteur de température dedans."), "warn");
}

async function setupFrame(args: string[]): Promise<number> {
  const guided = !args.includes("--yes") && interactive();
  await showHouse();
  if (guided) step(2, STEPS, tr("Frame", "Cadre"));
  else say();
  print(indent(pairText(await pair())));
  say();
  if (guided) say(c.dim(tr("Metro, football, Proxmox and more: cadre features. Everything else: cadre.", "Métro, football, Proxmox et autres : cadre features. Tout le reste : cadre.")));
  return 0;
}

const indent = (text: string) => text.split("\n").map((l) => `  ${l}`).join("\n");

// --- features ---------------------------------------------------------------------------------------------------------

/** Returns whether something was changed. */
async function featureScreen(f: Feature): Promise<boolean> {
  const env = envFile.read(), own = configFile.read();
  const on = isOn(f, env, own);
  if (on || f.ready(env, own)) {
    const what = await select(f.title, [
      on ? { label: tr("Turn it off", "La désactiver"), value: "off" } : { label: tr("Turn it on", "L'activer"), value: "on" },
      { label: tr("Change its settings", "Modifier ses réglages"), value: "edit" }]);
    if (!what) return false;
    if (what !== "edit") {
      if (what === "off") turnOff(f, configFile); else turnOn(f, {}, envFile, configFile);
      note(what === "off" ? tr(`${f.title}: off, its settings are kept.`, `${f.title} : désactivé, ses réglages sont gardés.`) : tr(`${f.title}: on.`, `${f.title} : activé.`), "ok");
      return true;
    }
  }
  const change = await f.ask(env, own);
  if (!change) return false;
  turnOn(f, change, envFile, configFile);
  note(tr(`${f.title}: on.`, `${f.title} : activé.`), "ok");
  return true;
}

async function featuresMenu(): Promise<number> {
  let changed = false;
  for (;;) {
    const env = envFile.read(), own = configFile.read();
    const list = features();
    const id = await select(tr("Optional features", "Fonctions facultatives"), [
      ...list.map((f) => ({ label: f.title, value: f.id, hint: describe(f, isOn(f, env, own)) })),
      { label: changed ? tr("Apply and leave", "Appliquer et quitter") : tr("Leave", "Quitter"), value: "" }]);
    if (!id) return changed ? HANDOFF.apply : 0;
    if (await guarded(() => featureScreen(list.find((f) => f.id === id)!))) changed = true;
    say();
  }
}

/** Shows what went wrong and goes back to the menu: a service that does not answer, a broken config.json. */
async function guarded(work: () => Promise<boolean>): Promise<boolean> {
  try { return await work(); } catch (e) {
    if (!(e as { shown?: boolean }).shown) note((e as Error).message, "error");
    return false;
  }
}

// --- menu -------------------------------------------------------------------------------------------------------------

async function menu(): Promise<number> {
  banner("Cadre", tr("What do you want to do? Esc or Ctrl-C leaves.", "Que veux-tu faire ? Esc ou Ctrl-C pour quitter."));
  const item = (label: string, value: string) => ({ label, value, hint: `cadre ${value}` });
  for (;;) {
    const what = await select("Cadre", [
      item(tr("Status", "État"), "status"), item(tr("Connect a screen", "Connecter un écran"), "pair"),
      item(tr("Optional features", "Fonctions facultatives"), "features"), item(tr("Configuration in use", "Configuration utilisée"), "config"),
      item(tr("Step-by-step setup", "Installation pas à pas"), "setup"), item(tr("Restart the server", "Redémarrer le serveur"), "restart"),
      item(tr("Follow the log", "Suivre le journal"), "logs"), item(tr("Update", "Mettre à jour"), "update"), item(tr("Uninstall", "Désinstaller"), "uninstall"),
      { label: tr("Leave", "Quitter"), value: "" }], { initial: envFile.read().HA_TOKEN ? 0 : 4 });
    if (!what) return 0;
    if (what in HANDOFF) return HANDOFF[what as HostAction];
    await guarded(async () => { await run(what, []); return true; });
    say();
  }
}

// --- commands ---------------------------------------------------------------------------------------------------------

async function run(command: string, args: string[]): Promise<number> {
  const json = args.includes("--json");
  const show = (value: unknown, text: () => string) => print(json ? JSON.stringify(value, null, 2) : text());
  switch (command) {
    case "setup-home": return setupHome(args);
    case "setup-frame": return setupFrame(args);
    case "wait":
      await spin(tr("Restarting the server", "Redémarrage du serveur"), new Server(envFile.read()).waitHealthy(), () => tr("The server answers", "Le serveur répond"));
      return 0;
    case "menu": return menu();
    case "version": {
      const v = await version(new Server(envFile.read()));
      show({ version: v, image: host.image }, () => `cadre ${v ?? tr("(unknown version)", "(version inconnue)")}  ${host.image ?? ""}`);
      return 0;
    }
    case "status": {
      const s: Status = await status();
      show(s, () => statusText(s));
      return s.service.answers && s.homeAssistant.ok ? 0 : 1;
    }
    case "pair": {
      const p = await pair();
      show(p, () => pairText(p));
      return 0;
    }
    case "config": {
      const r = await config();
      show(r, () => [
        !r.exists ? tr(`${r.file} does not exist: everything comes from Home Assistant.`, `${r.file} n'existe pas : tout vient de Home Assistant.`)
          : r.problems.length ? [`${r.file}:`, ...r.problems.map((p) => c.yellow(`  ${p}`))].join("\n") : c.green(tr(`${r.file} is valid.`, `${r.file} est valide.`)),
        r.config ? JSON.stringify(r.config, null, 2) : tr("The server does not answer: what it found cannot be shown.", "Le serveur ne répond pas : ce qu'il a trouvé ne peut pas être montré."),
      ].join("\n"));
      return r.problems.length ? 1 : 0;
    }
    case "features": {
      const [action, id, ...pairs] = args.filter((a) => a !== "--json" && a !== "--yes");
      if (action === "on" || action === "off") {
        const { result, code } = setFeature(action, id, pairs);
        show(result, () => `${result.id}: ${result.on ? tr("on", "activé") : tr("off", "désactivé")}`);
        return code;
      }
      if (action) throw new Failure(tr(`unknown action "${action}"`, `action inconnue : ${action}`), "cadre features on|off <id>");
      if (!json && interactive()) return featuresMenu();
      const list = featureList();
      show(list, () => list.map((f) => [`${f.id.padEnd(10)} ${f.on ? "on " : "off"}  ${f.title}`, ...f.fields.map((x) => `${" ".repeat(16)}${x.key}${x.optional ? "?" : ""}  ${c.dim(x.label)}`)].join("\n")).join("\n"));
      return 0;
    }
  }
  throw new Failure(tr(`unknown command ${command}`, `commande inconnue : ${command}`), "cadre --help");
}

const [command = "menu", ...args] = process.argv.slice(2);
const json = args.includes("--json");
if (json) messagesToStderr();
let code = 0;
try {
  code = await run(command, args);
} catch (e) {
  const message = (e as Error).message, fix = e instanceof Failure ? e.fix : undefined;
  if (json) print(JSON.stringify({ error: message, ...(fix ? { fix } : {}) }, null, 2));
  else if (!(e as { shown?: boolean }).shown) console.error(`cadre: ${message}${fix ? `\n  ${fix}` : ""}`);
  code = 1;
} finally {
  releaseTerminal();
}
await flush();
process.exit(code);
