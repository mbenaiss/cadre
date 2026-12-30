// One short conversation with Home Assistant to learn what the house is made of.
import type { House } from "./discovery.ts";

const QUESTIONS = {
  config: "get_config", states: "get_states", areas: "config/area_registry/list",
  devices: "config/device_registry/list", entities: "config/entity_registry/list",
} as const;

export const socketUrl = (haUrl: string) => `${haUrl.replace(/^http/, "ws")}/api/websocket`;

export function readHouse(haUrl: string, token: string, timeoutMs = 15_000): Promise<House> {
  const { promise, resolve, reject } = Promise.withResolvers<House>();
  const keys = Object.keys(QUESTIONS) as (keyof typeof QUESTIONS)[], answers: Record<string, any> = {};
  const ws = new WebSocket(socketUrl(haUrl));
  const timer = setTimeout(() => reject(new Error("no answer in time")), timeoutMs);
  ws.onmessage = ({ data }) => {
    let m: any;
    try { m = JSON.parse(String(data)); } catch { reject(new Error("unexpected answer")); return; }
    if (m.type === "auth_required") ws.send(JSON.stringify({ type: "auth", access_token: token }));
    else if (m.type === "auth_invalid") reject(new Error("the token is refused, connect Home Assistant again from the settings of the frame"));
    else if (m.type === "auth_ok") keys.forEach((key, i) => ws.send(JSON.stringify({ id: i + 1, type: QUESTIONS[key] })));
    else if (m.type === "result") {
      const key = keys[m.id - 1];
      if (!m.success || !key) { reject(new Error(`${key ?? "a request"} is refused`)); return; }
      answers[key] = m.result;
      if (Object.keys(answers).length < keys.length) return;
      // Half of the entities are still missing while it starts: that house would replace the right one.
      if (answers.config.state && answers.config.state !== "RUNNING") reject(new Error("still starting"));
      else resolve(answers as House);
    }
  };
  ws.onerror = () => reject(new Error(`no connection to ${haUrl}`));
  ws.onclose = () => reject(new Error("connection closed"));
  return promise.finally(() => { clearTimeout(timer); ws.close(); });
}
