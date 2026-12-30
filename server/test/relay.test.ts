import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { type Link, relay } from "../src/ha-relay.ts";
import { screen } from "./client.ts";
import { HA_TOKEN, fakeHomeAssistant } from "./fake-ha.ts";

const serve = (haUrl: string, beatMs: number) => Bun.serve<Link>({
  port: 0, hostname: "127.0.0.1", websocket: relay("jeton-du-cadre", undefined, beatMs, () => ({ url: haUrl, token: HA_TOKEN, ready: true, locked: true })).websocket,
  fetch: (req, srv) => (srv.upgrade(req, { data: { state: "waiting" } }) ? undefined : new Response(null, { status: 400 })),
});
const signIn = async (url: string) => {
  const s = screen(url);
  await s.next();
  s.send({ type: "auth", access_token: "jeton-du-cadre" });
  expect(await s.next()).toMatchObject({ type: "auth_ok" });
  return s;
};

test("a Home Assistant that lost its power is noticed, although nothing closed", async () => {
  const text = (m: unknown) => { const b = Buffer.from(JSON.stringify(m)); return Buffer.concat([Buffer.from([0x81, b.length]), b]); };
  // Signs in, then never answers again, not even to a ping.
  let step = 0;
  const frozen = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: {
    data(socket, data) {
      if (step === 0) {
        const key = /sec-websocket-key: (.+)\r\n/i.exec(data.toString())![1]!;
        const accept = createHash("sha1").update(key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").digest("base64");
        socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
        socket.write(text({ type: "auth_required" }));
      } else if (step === 1) socket.write(text({ type: "auth_ok" }));
      step++;
    },
  } });
  const wallframe = serve(`http://127.0.0.1:${frozen.port}`, 40), s = await signIn(wallframe.url.origin);
  expect(await s.closed).toBe(1013);
  await wallframe.stop(true);
  frozen.stop(true);
});

test("a quiet house is not a dead one", async () => {
  const ha = fakeHomeAssistant();
  const wallframe = serve(ha.url, 40), s = await signIn(wallframe.url.origin);
  await Bun.sleep(250);
  s.send({ id: 1, type: "energy/get_prefs" });
  expect(await s.next()).toMatchObject({ id: 1, success: true });
  await wallframe.stop(true);
  ha.stop();
});
