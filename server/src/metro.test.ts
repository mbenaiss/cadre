import { expect, test } from "bun:test";
import { metroActive, metroConfigured, pattern, withoutLine } from "./metro.ts";

test("the hours are the ones of Paris, whatever the server says", () => {
  expect(metroActive([6, 20], new Date("2026-11-14T05:30:00Z"))).toBe(true);
  expect(metroActive([7, 20], new Date("2026-11-14T05:30:00Z"))).toBe(false);
  expect(metroActive(undefined, new Date("2026-11-14T19:00:00Z"))).toBe(false);
});

test("a message does not repeat the name of the line", () => {
  expect(withoutLine("Métro 1 : Trafic interrompu entre Bastille et Nation", "Métro 1")).toBe("Trafic interrompu entre Bastille et Nation");
  expect(withoutLine("METRO 1 : Trafic ralenti", "Métro 1")).toBe("Trafic ralenti");
  expect(withoutLine("Trafic ralenti", "Métro 1")).toBe("Trafic ralenti");
  expect(withoutLine("Métro 1 : Trafic ralenti")).toBe("Métro 1 : Trafic ralenti");
});

test("nothing is asked without a key, and a wrong regex hides nothing", () => {
  expect(metroConfigured({ line: "C01371", quay: "99999" })).toBe(false);
  expect(pattern("la d.fense")!.test("La Défense")).toBe(true);
  expect(pattern("(")).toBeNull();
  expect(pattern()).toBeNull();
});
