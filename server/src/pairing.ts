// Gives the token of the frame to a screen whose owner can read the log of the server.
import { createHash, randomInt, timingSafeEqual } from "node:crypto";

export const VALID_MINUTES = 15;
const MAX_FAILURES = 5;

/** Same time whatever the difference, length included. */
export function same(a: string, b: string): boolean {
  const hash = (s: string) => createHash("sha256").update(s).digest();
  return timingSafeEqual(hash(a), hash(b));
}

export type Attempt = { status: 200 } | { status: 403 | 410 | 429; error: "wrong_code" | "expired" | "too_many_attempts" };

export class Pairing {
  #code = "";
  #until = 0;
  // Counted for everyone together: an attacker on the network can have as many addresses as needed.
  #failures = 0;
  constructor(private now: () => number = Date.now) { this.renew(); }

  renew(): string {
    this.#code = String(randomInt(1_000_000)).padStart(6, "0");
    this.#until = this.now() + VALID_MINUTES * 60_000;
    this.#failures = 0;
    return this.#code;
  }
  get code() { return this.#code; }

  try(code: unknown): Attempt {
    if (this.now() >= this.#until) return { status: 410, error: "expired" };
    if (this.#failures >= MAX_FAILURES) return { status: 429, error: "too_many_attempts" };
    if (typeof code === "string" && same(code, this.#code)) return { status: 200 };
    this.#failures++;
    return { status: 403, error: "wrong_code" };
  }
}
