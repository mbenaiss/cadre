// Sends the addresses of the documentation to the fake servers of the tests.
import dns from "node:dns/promises";

// No name exists, as for a .local name in a container.
dns.lookup = (async (host: string) => { throw new Error(`ENOTFOUND ${host}`); }) as unknown as typeof dns.lookup;

const real = globalThis.fetch;
const map: [string, string][] = [["http://192.0.2.10:8123", `http://127.0.0.1:${process.env.FAKE_HA}`], ["http://127.0.0.1:8787", `http://127.0.0.1:${process.env.FAKE_CADRE}`]];
globalThis.fetch = (async (url: string, init?: RequestInit) => {
  const [from, to] = map.find(([a]) => url.startsWith(a)) ?? [];
  if (!from) throw new Error(`a test wanted to reach ${url}`);
  const r = await real(url.replace(from, to!), init);
  return new Response(await r.text(), { status: r.status, headers: r.headers });
}) as typeof fetch;
