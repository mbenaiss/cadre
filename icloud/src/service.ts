// iCloud module, run by the server of wallframe. Nothing here is authenticated: the server checks the token of the frame
// before it calls handle().
import { join } from "node:path";
import { Connector } from "./connector";
import { UserError, classify, errorName } from "./errors";

const env = (name: string) => process.env[name]?.trim() ?? "", data = env("DATA_DIR") || "/data";
const c = new Connector({
  config: env("CONFIG_DIR") || join(data, "icloud"), photos: env("PHOTOS_DIR") || join(data, "photos"),
  interval: Number(env("INTERVAL") || 900), max: Number(env("MAX_PHOTOS") || 1500),
});
const actions: Record<string, (b: any) => unknown> = {
  "GET state": () => c.snapshot(),
  "GET albums": () => c.albums(),
  "GET key": () => ({ key: c.sealer.publicKey() }),
  "GET phones": () => c.phones(),
  "POST unlock": (b) => c.unlock(b.sealed),
  "POST login": (b) => c.login(b.account, b.sealed),
  "POST sms": (b) => c.sendSms(b.phone),
  "POST code": (b) => c.code(b.code, b.phone),
  "POST sources": (b) => c.select(b.sources),
  "POST sync": () => c.syncNow(),
};

/** The action behind « /icloud/albums », or null when there is none for this method. */
export function icloudAction(method: string, pathname: string): string | null {
  const action = `${method} ${/^\/icloud\/([a-z]+)$/.exec(pathname)?.[1]}`;
  return Object.hasOwn(actions, action) ? action : null;
}

export async function handle(action: string, text = ""): Promise<{ status: number; data: unknown }> {
  let body: unknown;
  try { body = JSON.parse(text || "{}") ?? {}; } catch { return { status: 400, data: { error: "bad_request" } }; }
  try {
    return { status: 200, data: await actions[action]!(body) };
  } catch (e) {
    if (e instanceof UserError) return { status: e.status, data: { error: e.code } };
    console.warn(`${action} failed:`, errorName(e));
    return { status: 502, data: { error: classify(e) } };
  }
}

export const start = () => void c.runForever();
