// Loaded before the server under test: 192.0.2.10 is the Home Assistant of the test, and 127.0.0.1 stays refused.
const LAN = "192.0.2.10:8123", home = new URL(process.env.WALLFRAME_TEST_HA!).host;
const { fetch: realFetch, WebSocket: RealSocket } = globalThis;
globalThis.fetch = (async (url: string, init?: RequestInit) => {
  const r = await realFetch(String(url).replace(LAN, home), init);
  return new Response(await r.arrayBuffer(), { status: r.status, headers: r.headers });
}) as typeof fetch;
globalThis.WebSocket = class extends RealSocket { constructor(url: string) { super(url.replace(LAN, home)); } } as typeof WebSocket;
