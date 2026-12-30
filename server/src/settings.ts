// What is set from the frame, in data/state/settings.json. .env and config.json are written by hand and win: the frame
// shows those values without changing them.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { type Json, merge } from "./config.ts";
import { STATE_DIR, env, homeAssistantUrl, writeAtomic } from "./env.ts";

export type SecretName = "HA_TOKEN" | "IDFM_PRIM_KEY" | "PVE_TOKEN";
interface Kept { haUrl?: string; secrets: Partial<Record<SecretName, string>>; config: Json }
export type Change = { haUrl?: string; secrets?: Partial<Record<SecretName, string>>; config?: Json };

export class Settings {
  #kept: Kept = { secrets: {}, config: {} };
  constructor(private file: string) {
    let text = "";
    try { text = readFileSync(file, "utf8"); } catch { return; }
    try { this.#kept = { ...this.#kept, ...JSON.parse(text) }; } catch { console.error(`${file} cannot be read: what was set from the frame is lost, set it again.`); }
  }
  get haUrl() { return this.#kept.haUrl ?? ""; }
  get config(): Json { return this.#kept.config; }
  secret(name: SecretName) { return this.#kept.secrets[name] ?? ""; }

  /** `config` is merged with what was there, null removes. Throws when the file cannot be written. */
  set(change: Change) {
    const next: Kept = {
      haUrl: change.haUrl ?? this.#kept.haUrl, secrets: { ...this.#kept.secrets, ...change.secrets },
      config: merge(this.#kept.config, change.config ?? {}),
    };
    writeAtomic(this.file, JSON.stringify(next));
    this.#kept = next;
  }
}

export const settings = new Settings(join(STATE_DIR, "settings.json"));

export const secret = (name: Exclude<SecretName, "HA_TOKEN">) => env(name) || settings.secret(name);

export interface HomeAssistant { url: string; token: string; ready: boolean; locked: boolean }

let fromEnv: HomeAssistant | undefined;
/** Address and token always come from the same place: a token must not follow an address that was changed elsewhere. */
export function homeAssistant(): HomeAssistant {
  if (env("HA_URL") || env("HA_TOKEN")) {
    if (!fromEnv) { const url = homeAssistantUrl(), token = env("HA_TOKEN"); fromEnv = { url, token, ready: !!(url && token), locked: true }; }
    return fromEnv;
  }
  const url = settings.haUrl, token = settings.secret("HA_TOKEN");
  return { url, token, ready: !!(url && token), locked: false };
}
