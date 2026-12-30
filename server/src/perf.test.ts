import { expect, test } from "bun:test";
import { lastPerf, savePerf } from "./perf.ts";

test("keeps the frame measurements and nothing else", () => {
  expect(savePerf("nope")).toBe(false);
  expect(savePerf({ bundle: "index-saQEjrIz.js", fps: 57, decodeMs: 41, token: "secret", fetchMs: Infinity })).toBe(true);
  const { at, ...rest } = lastPerf()!;
  expect(rest).toEqual({ bundle: "index-saQEjrIz.js", fps: 57, decodeMs: 41 });
});
