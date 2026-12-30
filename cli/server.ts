import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Json } from "./configfile.ts";
import { tr } from "./lang.ts";

/** What the host script knows and this container cannot find out. Nothing secret: `docker inspect` shows it. */
export const host = {
  home: process.env.CADRE_MOUNT || "/cadre",
  /** Path of the same folder on the computer, for the messages. */
  homeShown: process.env.CADRE_HOME_SHOWN || "~/cadre",
  addresses: (process.env.CADRE_HOST_ADDRESSES ?? "").split(" ").filter(Boolean),
  /** `name=address` for the .local names, that a container cannot resolve. */
  resolved: Object.fromEntries((process.env.CADRE_RESOLVED ?? "").split(" ").filter((x) => x.includes("=")).map((x) => x.split("="))) as Record<string, string>,
  service: (process.env.CADRE_SERVICE ?? "absent") as "running" | "stopped" | "absent",
  image: process.env.CADRE_IMAGE_NAME || null,
};

export const pageUrl = (env: Record<string, string>) => {
  const address = host.addresses[0];
  return address ? `http://${address}:${env.CADRE_PORT || "8787"}` : null;
};

export type Icloud = { state: string; syncedAt: string | null };
export type Answer<T> = { ok: true; data: T } | { ok: false; status: number };

/** The running server. This container then shares its network, so it is always on the loopback address. */
export class Server {
  readonly url = "http://127.0.0.1:8787";
  constructor(readonly env: Record<string, string>) {}

  get token(): string {
    if (this.env.CADRE_FRAME_TOKEN) return this.env.CADRE_FRAME_TOKEN;
    const file = join(host.home, "data/state/frame-token");
    if (!existsSync(file)) return "";
    try { return readFileSync(file, "utf8").trim(); } catch {
      const owner = `${process.getuid?.()}:${process.getgid?.()}`;
      throw new Error(tr(
        `${host.homeShown}/data/state/frame-token belongs to another user. Write CADRE_USER=${owner} in ${host.homeShown}/.env, run sudo chown -R ${owner} ${host.homeShown}/data, then cadre restart`,
        `${host.homeShown}/data/state/frame-token appartient à un autre utilisateur. Écris CADRE_USER=${owner} dans ${host.homeShown}/.env, lance sudo chown -R ${owner} ${host.homeShown}/data, puis cadre restart`));
    }
  }

  async health(timeout = 3000): Promise<{ ok: boolean; version?: string } | null> {
    if (host.service !== "running") return null;
    try {
      const r = await fetch(`${this.url}/health`, { signal: AbortSignal.timeout(timeout) });
      return r.ok ? await r.json() as { ok: boolean; version?: string } : null;
    } catch { return null; }
  }

  async waitHealthy(limitMs = 60_000): Promise<void> {
    const end = Date.now() + limitMs;
    while (Date.now() < end) {
      if ((await this.health())?.ok) return;
      await Bun.sleep(500);
    }
    throw new Error(tr("the server does not answer: cadre logs shows why", "le serveur ne répond pas : cadre logs montre pourquoi"));
  }

  async #ask<T>(method: string, path: string, timeout: number): Promise<Answer<T>> {
    if (host.service !== "running") return { ok: false, status: 0 };
    const { token } = this;
    try {
      const r = await fetch(`${this.url}${path}`, { method, headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(timeout) });
      return r.ok ? { ok: true, data: await r.json() as T } : { ok: false, status: r.status };
    } catch { return { ok: false, status: 0 }; }
  }

  // The first answer waits for Home Assistant, up to 12 seconds.
  config = () => this.#ask<Json>("GET", "/config", 20_000);
  newCode = () => this.#ask<{ code: string; validMinutes: number }>("POST", "/pair/new", 5000);
  icloud = () => this.#ask<Icloud>("GET", "/icloud/state", 5000);
  /** When a screen last talked to the server. */
  frame = () => this.#ask<{ at: string | null }>("GET", "/frame/seen", 5000);
}

export function refusal(status: number): string {
  if (status === 0) return tr("the server does not answer: cadre logs shows why", "le serveur ne répond pas : cadre logs montre pourquoi");
  if (status === 401) return tr(
    `the server refuses the token of ${host.homeShown}: run cadre restart, then try again`,
    `le serveur refuse le jeton de ${host.homeShown} : lance cadre restart, puis réessaie`);
  if (status === 404) return tr("this version of the server cannot do it: run cadre update", "cette version du serveur ne sait pas le faire : lance cadre update");
  return tr(`the server answered ${status}`, `le serveur a répondu ${status}`);
}

export type House = Record<"rooms" | "lights" | "calendars" | "sensors" | "players" | "scenes" | "doors", number>;

/** How many things of each kind the configuration holds. A sensor used in two places counts once. */
export function count(config: Json): House {
  const list = (v: unknown): any[] => (Array.isArray(v) ? v : []);
  const obj = (v: unknown) => (v ?? {}) as Record<string, any>;
  const rooms = list(config.rooms);
  const sensors = new Set<string>([
    ...rooms.flatMap((r) => [r?.temp, r?.hum, r?.co2, r?.pm]),
    ...[config.doors, config.leaks, config.smoke].flatMap((l) => list(l).map((x) => x?.id)),
    ...list(config.presence), ...Object.values(obj(config.energy)),
  ].filter((id) => typeof id === "string"));
  const lights = new Set([...list(config.lights).map((l) => l?.id), ...rooms.map((r) => r?.light)].filter((id) => typeof id === "string"));
  return {
    rooms: rooms.length, lights: lights.size, calendars: list(config.calendars).length, sensors: sensors.size,
    players: list(obj(config.music).players).length, scenes: list(config.scenes).length, doors: list(config.doors).length,
  };
}
