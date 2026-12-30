/** A screen: keeps every message, and waits for the ones a test needs. */
export function screen(url: string) {
  const ws = new WebSocket(url.replace(/^http/, "ws") + "/ha/api/websocket");
  ws.binaryType = "arraybuffer";
  const received: (string | ArrayBuffer)[] = [];
  let read = 0, wake = () => {};
  const closed = new Promise<number>((ok) => { ws.onclose = (e) => { ok(e.code); wake(); }; });
  ws.onmessage = ({ data }) => { received.push(data); wake(); };
  return {
    received, closed, close: () => ws.close(),
    send: (m: unknown) => ws.send(m instanceof Uint8Array ? m : JSON.stringify(m)),
    async next(): Promise<any> {
      const end = Date.now() + 5000;
      while (received.length <= read) {
        if (Date.now() > end) throw new Error("no message");
        await Promise.race([new Promise<void>((ok) => { wake = ok; }), Bun.sleep(100)]);
      }
      const m = received[read++]!;
      return typeof m === "string" ? JSON.parse(m) : new Uint8Array(m);
    },
  };
}
