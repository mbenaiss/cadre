import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { STATE_DIR, env, writeAtomic } from "./env.ts";

/** The token the screens use: WALLFRAME_FRAME_TOKEN, or one made at the first start and kept. */
export function frameToken(file = join(STATE_DIR, "frame-token")): string {
  const given = env("WALLFRAME_FRAME_TOKEN");
  if (given) return given;
  try { const kept = readFileSync(file, "utf8").trim(); if (kept) return kept; } catch { /* first start */ }
  const token = randomBytes(32).toString("base64url");
  try { writeAtomic(file, token); } catch { /* reported at start */ }
  return token;
}
