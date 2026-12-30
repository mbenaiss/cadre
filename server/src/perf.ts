// Last slideshow measurements sent by the frame: it has no remote access (USB debugging only).
const FIELDS = ["bundle", "slides", "fetchMs", "decodeMs", "fps", "worstFrameMs"] as const;
let last: Record<string, unknown> | null = null;

export function savePerf(body: unknown) {
  if (!body || typeof body !== "object") return false;
  const got = body as Record<string, unknown>;
  const clean: Record<string, unknown> = {};
  for (const k of FIELDS) {
    const v = got[k];
    if (typeof v === "number" && Number.isFinite(v)) clean[k] = v;
    else if (typeof v === "string") clean[k] = v.slice(0, 40);
  }
  last = { ...clean, at: new Date().toISOString() };
  return true;
}
export const lastPerf = () => last;
