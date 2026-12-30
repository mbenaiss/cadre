import { expect, test } from "bun:test";
import { allowed } from "./ha-allow.ts";

const ask = (m: object, script?: string) => allowed(JSON.stringify({ id: 7, ...m }), script);
const call = (domain: string, service: string) => ({ type: "call_service", domain, service, service_data: {} });

test("what the dashboard does goes through", () => {
  for (const m of [{ type: "subscribe_entities" }, { type: "todo/item/list", entity_id: "todo.rappels" }, call("light", "turn_on"), call("scene", "turn_on"), call("vacuum", "start")])
    expect(ask(m)).toEqual({ text: JSON.stringify({ id: 7, ...m }) });
});

test("the rest is refused", () => {
  for (const m of [
    { type: "auth/long_lived_access_token", client_name: "Tablette", lifespan: 3650 }, { type: "config/auth/create", name: "Zoe" }, { type: "supervisor/api", endpoint: "/host/reboot" },
    { type: "render_template", template: "{{ states }}" }, { type: "execute_script", sequence: [] }, { type: "subscribe_events" },
    call("homeassistant", "restart"), call("hassio", "host_shutdown"), call("siren", "turn_on"), call("lock", "unlock"), call("shell_command", "reboot"),
    call("switch", "turn_off"), call("constructor", "toggle"), { type: "call_service", domain: ["light"], service: "toggle" }, {},
  ]) expect(ask(m)).toEqual({ id: 7 });
  for (const data of ["[]", "null", "{", new Uint8Array([123, 125])]) expect(allowed(data)).toBeNull();
});

test("one script, the one of the settings", () => {
  expect(ask(call("script", "jouer_playlist"), "jouer_playlist")).toHaveProperty("text");
  expect(ask(call("script", "ouvrir_garage"), "jouer_playlist")).toEqual({ id: 7 });
  expect(ask(call("script", "turn_on"))).toEqual({ id: 7 });
});

test("a key written twice cannot hide the real request", () => {
  expect(allowed('{"id":7,"type":"auth/current_user","type":"ping"}')).toEqual({ text: '{"id":7,"type":"ping"}' });
});
