// `wallframe pair` runs this in the container of the server: a new code, without the token of the frame leaving it.
import { env } from "./env.ts";
import { frameToken } from "./frame-token.ts";

try {
  const r = await fetch(`http://127.0.0.1:${env("PORT") || 8787}/pair/new`, { method: "POST", headers: { Authorization: `Bearer ${frameToken()}` }, signal: AbortSignal.timeout(5000) });
  if (!r.ok) throw new Error(`the server answered ${r.status}`);
  console.log((await r.json() as { code: string }).code);
} catch (e) {
  console.error((e as Error).message);
  process.exit(1);
}
