import { expect, test } from "bun:test";
import { Pairing, same } from "./pairing.ts";

const wrongFor = (code: string) => (code === "482913" ? "482914" : "482913");

test("five wrong codes close the door, for the right one too", () => {
  const p = new Pairing(() => 0);
  expect(p.code).toMatch(/^\d{6}$/);
  for (let i = 0; i < 4; i++) expect(p.try(wrongFor(p.code))).toEqual({ status: 403, error: "wrong_code" });
  expect(p.try(p.code)).toEqual({ status: 200 });
  expect(p.try(Number(p.code))).toEqual({ status: 403, error: "wrong_code" });
  expect(p.try(p.code)).toEqual({ status: 429, error: "too_many_attempts" });
});

test("a code lives fifteen minutes, a new one starts over", () => {
  let now = 0;
  const p = new Pairing(() => now), first = p.code;
  now = 15 * 60_000 - 1;
  expect(p.try(first).status).toBe(200);
  now++;
  expect(p.try(first)).toEqual({ status: 410, error: "expired" });
  expect(p.try(p.renew()).status).toBe(200);
});

test("compares whole values", () => {
  expect([same("jeton", "jeton"), same("jeton", "jetons"), same("", "jeton"), same("jetom", "jeton")]).toEqual([true, false, false, false]);
});
