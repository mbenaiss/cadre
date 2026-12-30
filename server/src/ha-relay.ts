// WebSocket between a screen and Home Assistant. The screen signs in with the token of the frame, the server signs in
// with HA_TOKEN, then passes on what ha-allow.ts lets through; the answers come back unchanged.
import type { ServerWebSocket, WebSocketHandler } from "bun";
import { env } from "./env.ts";
import { allowed } from "./ha-allow.ts";
import { socketUrl } from "./ha-session.ts";
import { same } from "./pairing.ts";

export interface Link { state: "waiting" | "opening" | "ready"; home?: WebSocket; timer?: Timer; beat?: Timer; alive?: boolean }
type Screen = ServerWebSocket<Link>;

const LOGIN_MS = 10_000;
const BEAT_MS = 30_000;
const POLICY = 1008, TRY_AGAIN = 1013;

export function relay(haUrl: string, frameToken: string, script: () => string | undefined = () => undefined, beatMs = BEAT_MS): WebSocketHandler<Link> {
  let warned = "";
  const warn = (message: string) => { if (message !== warned) console.warn(message); warned = message; };

  const open = (screen: Screen) => {
    const link = screen.data, home = new WebSocket(socketUrl(haUrl));
    link.home = home;
    link.state = "opening";
    home.binaryType = "arraybuffer";
    home.onmessage = ({ data }) => {
      link.alive = true;
      if (link.state === "ready") { screen.send(data as string | ArrayBuffer); return; }
      let m: { type?: string };
      try { m = JSON.parse(String(data)); } catch { screen.close(TRY_AGAIN); return; }
      if (m.type === "auth_required") home.send(JSON.stringify({ type: "auth", access_token: env("HA_TOKEN") }));
      else if (m.type === "auth_ok") {
        clearTimeout(link.timer);
        link.state = "ready";
        warned = "";
        screen.send(String(data));
        // A house that lost its power closes nothing: without this, the screen would wait for alerts that cannot come.
        link.beat = setInterval(() => {
          if (!link.alive) { screen.close(TRY_AGAIN, "Home Assistant is silent"); return; }
          link.alive = false;
          home.ping();
        }, beatMs);
      } else {
        // Not « auth_invalid »: the token of the screen is right, the one of the server is not.
        warn("Home Assistant refuses HA_TOKEN: create a new long-lived token");
        screen.close(TRY_AGAIN, "Home Assistant refused the server");
      }
    };
    home.addEventListener("pong" as "message", () => { link.alive = true; });
    home.onerror = () => warn(`Home Assistant does not answer at ${haUrl}`);
    home.onclose = () => screen.close(TRY_AGAIN, "Home Assistant is away");
  };

  return {
    maxPayloadLength: 4 * 1024 * 1024,
    // The first event holds every entity. Dropping a message would leave the screen wrong for ever: better start again.
    backpressureLimit: 16 * 1024 * 1024,
    closeOnBackpressureLimit: true,
    open(screen) {
      screen.data.timer = setTimeout(() => screen.close(screen.data.state === "waiting" ? POLICY : TRY_AGAIN, "Too slow"), LOGIN_MS);
      screen.send('{"type":"auth_required","ha_version":"cadre"}');
    },
    message(screen, data) {
      const link = screen.data;
      if (link.state === "ready") {
        const m = allowed(data, script());
        if (m && "text" in m) link.home!.send(m.text);
        else if (m && typeof m.id === "number") screen.send(JSON.stringify({ id: m.id, type: "result", success: false, error: { code: "unauthorized", message: "Action non autorisée depuis cet écran" } }));
        return;
      }
      let m: { type?: string; access_token?: unknown } | null = null;
      try { m = JSON.parse(String(data)); } catch { /* refused below */ }
      if (link.state === "waiting" && m?.type === "auth" && typeof m.access_token === "string" && same(m.access_token, frameToken)) { open(screen); return; }
      if (link.state === "waiting") screen.send('{"type":"auth_invalid","message":"Wrong token"}');
      screen.close(POLICY);
    },
    close(screen) {
      const { timer, beat, home } = screen.data;
      clearTimeout(timer);
      clearInterval(beat);
      if (home) { home.onclose = null; home.onerror = null; home.close(); }
    },
  };
}
