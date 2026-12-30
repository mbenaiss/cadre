import { afterAll, beforeAll, expect, test } from "bun:test";
import { type Network, addresses, checkToken, findHomeAssistant, nearby } from "../src/homeassistant.ts";
import { destinations, findStops, findTeams } from "../src/lookups.ts";
import { HA_TOKEN as TOKEN, fakeHomeAssistant } from "./fake-ha.ts";

const HA_ADDRESS = "http://192.0.2.10:8123";

let ha: ReturnType<typeof fakeHomeAssistant>, box: Bun.Server<undefined>;
beforeAll(() => { ha = fakeHomeAssistant(); box = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response("<title>Ma box</title>") }); });
afterAll(() => { ha.stop(); box.stop(true); });

const seen: string[] = [];
/** 192.0.2.10 is Home Assistant on 8123 and a router on 80; everything else is silent. */
const net: Network = {
  fetch: async (url, init) => {
    seen.push(url);
    const to = url.startsWith(`${HA_ADDRESS}/`) ? ha : url.startsWith("http://192.0.2.10/") ? box : null;
    if (!to) throw Object.assign(new Error("Unable to connect"), { code: "ConnectionRefused" });
    const r = await fetch(`http://127.0.0.1:${new URL(to.url).port}${new URL(url).pathname}`, init);
    return new Response(await r.text(), { status: r.status });
  },
  resolve: async (host) => { if (host !== "maison.example.org") throw new Error("ENOTFOUND"); },
};
const error = async (typed: string) => { const r = await findHomeAssistant(typed, net); return r.ok ? r.url : r.error; };

test("what people type becomes an address", () => {
  expect(addresses("192.0.2.10")).toEqual([HA_ADDRESS, "http://192.0.2.10"]);
  expect(addresses(`${HA_ADDRESS}/lovelace/0`)).toEqual([HA_ADDRESS]);
  expect(addresses("http://192.0.2.10:80")).toEqual(["http://192.0.2.10"]);
  expect(addresses("https://maison.example.org/")).toEqual(["https://maison.example.org"]);
  for (const bad of ["", "mon serveur", "ftp://192.0.2.10", "http://"]) expect(addresses(bad)).toEqual([]);
});

test("each problem has its own name", async () => {
  expect(await error("192.0.2.10")).toBe(HA_ADDRESS);
  expect(await error("http://192.0.2.10:80")).toBe("not_home_assistant");
  expect(await error("192.0.2.99")).toBe("unreachable");
  expect(await error("homeassistant.local")).toBe("local_name");
  expect(await error("maisn.example.org")).toBe("unreachable");
  expect(await error("localhost:8123")).toBe("this_machine");
  expect(await error("mon serveur")).toBe("bad_address");
  expect(await error("")).toBe("not_set");
});

test("the token is checked, and sent to no other address", async () => {
  seen.length = 0;
  expect(await checkToken(HA_ADDRESS, TOKEN, net)).toEqual({ ok: true, url: HA_ADDRESS, version: "2026.11.1", name: "Maison Martin", timeZone: "Europe/Paris" });
  expect(await checkToken(HA_ADDRESS, "incomplet", net)).toMatchObject({ ok: false, error: "wrong_token" });
  expect(seen).toEqual([`${HA_ADDRESS}/api/config`, `${HA_ADDRESS}/api/config`]);
});

test("http sent to https: the final address is kept", async () => {
  const redirecting: Network = { ...net, fetch: async () => Object.defineProperty(Response.json({ name: "Home Assistant" }), "url", { value: "https://maison.example.org/manifest.json" }) };
  expect(await findHomeAssistant("http://maison.example.org", redirecting)).toEqual({ ok: true, url: "https://maison.example.org" });
});

test("a certificate that is refused is told apart", async () => {
  const selfSigned: Network = { ...net, fetch: async () => { throw Object.assign(new Error("self signed certificate"), { code: "DEPTH_ZERO_SELF_SIGNED_CERT" }); } };
  expect(await findHomeAssistant("https://maison.example.org", selfSigned)).toMatchObject({ error: "certificate" });
});

test("Home Assistant is found next to the server, on private addresses only", async () => {
  const asked: string[] = [];
  const lan: Pick<Network, "fetch"> = { fetch: async (url) => {
    asked.push(url);
    if (url.startsWith("http://192.168.1.10:8123/")) return Response.json({ name: "Home Assistant" });
    if (url.startsWith("http://192.168.1.1:8123/")) return new Response("<title>Ma box</title>");
    throw new Error("Unable to connect");
  } };
  expect(await nearby("192.168.1.20", lan)).toEqual(["http://192.168.1.10:8123"]);
  expect(asked).toHaveLength(254);
  for (const other of ["93.184.216.34", "172.32.0.1", "maison.example.org", "", "192.168.1.20@93.184.216.34"]) expect(await nearby(other, lan)).toEqual([]);
  expect(asked).toHaveLength(254);
});

// --- public services: their answers, shortened ------------------------------------------------------------------------

test("the platforms of a stop are gathered, buses last", async () => {
  const row = (id: string, stop: string, mode: string, town = "Paris") => ({ id: `IDFM:${id}`, stop_id: `IDFM:${stop}`, stop_name: "Bastille", shortname: "1", mode, nom_commune: town });
  let asked = "";
  const stops = await findStops("1", 'Bastille"', async (url) => { asked = url; return Response.json({ results: [row("C00999", "11111", "Bus", "Melun"), row("C01371", "22097", "Metro"), row("C01371", "463000", "Metro")] }); });
  expect(new URL(asked).searchParams.get("where")).toBe('search(stop_name,"Bastille") and shortname="1"');
  expect(stops).toEqual([
    { line: "C01371", name: "Bastille", town: "Paris", badge: "1", mode: "Metro", quays: ["22097", "463000"] },
    { line: "C00999", name: "Bastille", town: "Melun", badge: "1", mode: "Bus", quays: ["11111"] }]);
});

test("a platform is known by where its trains go", async () => {
  const visit = (to: string) => ({ MonitoredVehicleJourney: { DestinationName: [{ value: to }] } });
  const answer = async () => Response.json({ Siri: { ServiceDelivery: { StopMonitoringDelivery: [{ MonitoredStopVisit: [visit("La Défense"), visit("La Défense")] }] } } });
  expect(await destinations("C01371", "22097", "cle", answer)).toEqual(["La Défense"]);
  expect(await destinations("C01371", "1", "cle", async () => new Response("", { status: 404 }))).toEqual([]);
  expect(destinations("C01371", "22097", "cle", async () => new Response("", { status: 401 }))).rejects.toThrow("key_refused");
});

test("teams are found by name", async () => {
  expect(await findTeams("real", async () => Response.json({ items: [{ id: "86", displayName: "Real Madrid", defaultLeagueSlug: "esp.1" }, { id: "20105", displayName: "Real Madrid", defaultLeagueSlug: "esp.w.1" }] })))
    .toEqual([{ id: "86", name: "Real Madrid", league: "LaLiga" }, { id: "20105", name: "Real Madrid", league: "Women" }]);
});
