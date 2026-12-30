// A small Home Assistant on 127.0.0.1 that writes down what it receives.
import type { ServerWebSocket } from "bun";
import type { House } from "../src/discovery.ts";

export const HA_TOKEN = "eyJ-jeton-longue-duree-de-la-maison";
export const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);

export const HOUSE: House = {
  areas: [{ area_id: "salon", name: "Salon" }, { area_id: "chambre_de_zoe", name: "Chambre de Zoe" }],
  devices: [{ id: "air-salon", area_id: "salon", name: "Air salon" }],
  entities: [
    { entity_id: "sensor.air_salon_temperature", device_id: "air-salon", platform: "matter" },
    { entity_id: "light.salon", area_id: "salon", platform: "hue" },
  ],
  states: [
    { entity_id: "sensor.air_salon_temperature", state: "21.4", attributes: { device_class: "temperature", friendly_name: "Air salon Température" } },
    { entity_id: "light.salon", state: "on", attributes: { friendly_name: "Salon" } },
    { entity_id: "calendar.famille", state: "off", attributes: { friendly_name: "Famille" } },
  ],
};

export function fakeHomeAssistant(house: House = HOUSE, port = 0) {
  const seen = { http: [] as { method: string; path: string; auth: string | null; speech: string | null; bytes: number }[], ws: [] as string[] };
  const control = { state: "RUNNING", token: HA_TOKEN };
  const sockets = new Set<ServerWebSocket<{ known: boolean }>>();
  const answers = (type: string) => ({
    get_config: { state: control.state, location_name: "Maison" }, get_states: house.states, "config/area_registry/list": house.areas,
    "config/device_registry/list": house.devices, "config/entity_registry/list": house.entities,
  } as Record<string, unknown>)[type];
  const server = Bun.serve<{ known: boolean }>({
    port, hostname: "127.0.0.1",
    async fetch(req, srv) {
      const { pathname, search } = new URL(req.url);
      if (pathname === "/api/websocket") return srv.upgrade(req, { data: { known: false } }) ? undefined : new Response(null, { status: 400 });
      const auth = req.headers.get("authorization");
      seen.http.push({ method: req.method, path: pathname + search, auth, speech: req.headers.get("x-speech-content"), bytes: (await req.arrayBuffer()).byteLength });
      if (pathname.startsWith("/api/calendars/")) {
        return auth === `Bearer ${control.token}` ? Response.json([{ summary: "Dentiste de Zoe", start: { date: "2026-11-14" }, end: { date: "2026-11-15" } }]) : new Response(null, { status: 401 });
      }
      if (pathname.startsWith("/api/stt/")) return Response.json({ result: "success", text: "allume le salon" });
      if (pathname.startsWith("/api/media_player_proxy/media_player.redirige")) return Response.redirect("http://192.0.2.66/", 302);
      if (pathname.startsWith("/api/media_player_proxy/media_player.page")) return new Response("<script>alert(1)</script>", { headers: { "Content-Type": "text/html" } });
      if (pathname.startsWith("/api/media_player_proxy/") || pathname.startsWith("/api/image/serve/")) {
        return new Response(JPEG, { headers: { "Content-Type": "image/jpeg", "Set-Cookie": "session=maison", "Cache-Control": "max-age=60" } });
      }
      return new Response("unexpected", { status: 418 });
    },
    websocket: {
      open(ws) { sockets.add(ws); ws.send(JSON.stringify({ type: "auth_required", ha_version: "2026.11.1" })); },
      close(ws) { sockets.delete(ws); },
      message(ws, data) {
        if (typeof data !== "string") { ws.send(data); return; }
        seen.ws.push(data);
        const m = JSON.parse(data);
        if (m.type === "auth") {
          ws.data.known = m.access_token === control.token;
          ws.send(JSON.stringify(ws.data.known ? { type: "auth_ok", ha_version: "2026.11.1" } : { type: "auth_invalid", message: "Invalid access token or password" }));
          if (!ws.data.known) ws.close();
          return;
        }
        ws.send(JSON.stringify({ id: m.id, type: "result", success: true, result: answers(m.type) ?? null }));
      },
    },
  });
  return { url: `http://127.0.0.1:${server.port}`, port: server.port!, seen, control, sockets, stop: () => server.stop(true) };
}
