import { expect, test } from "bun:test";
import { jsonError, parseJson } from "./json.ts";

test("says where and why", () => {
  const cases: [string, string][] = [
    ['{\n  "rooms": [],\n}', 'line 2, column 14: remove this "," before "}"'],
    ['{\n  "vacuum": "vacuum.aspirateur"\n  "lights": []\n}', 'line 3, column 3: "," or "}" is missing before this'],
    ["{ rooms: [] }", "line 1, column 3: a name between double quotes is expected here"],
    ['{ "allLights" "light.tout" }', 'line 1, column 15: ":" is missing before this'],
    ['{ "allLights": light.tout }', "line 1, column 16: a value is expected here"],
    ['{ "allLights": "light.tout }', "line 1, column 16: this text is not closed or holds a wrong character"],
    ['{ "lights": [', "line 1, column 14: a value is expected here"],
    ["{} {}", "line 1, column 4: nothing should follow the end of the content"],
    ["", "line 1, column 1: the file stops too early"],
  ];
  for (const [text, message] of cases) {
    if (text === '{ "lights": [') { expect(() => parseJson(text)).toThrow("line 1, column 14: the file stops too early"); continue; }
    expect(() => parseJson(text)).toThrow(message);
  }
});

test("agrees with JSON.parse", () => {
  const texts = ['{"a":[1,-2.5e+3,true,null,"\\u00e9\\n"],"b":{}}', " [ ] ", '"x"', "01", "1.", "-", "[1,]", '{"a":1,}', "[1 2]", '"\\x"', "\"\n\"", "tru", "{}}", "[[[]]]", "nul", '{"a"}', "+1", "\u00a0{}"];
  for (const text of texts) {
    let valid = true;
    try { JSON.parse(text); } catch { valid = false; }
    expect([text, jsonError(text) === null]).toEqual([text, valid]);
  }
  expect(parseJson('\ufeff{"vacuum":"vacuum.aspirateur"}')).toEqual({ vacuum: "vacuum.aspirateur" });
});
