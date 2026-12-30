import { expect, test } from "bun:test";
import { haTarget } from "./ha-proxy.ts";

test("the four known addresses, each with its method", () => {
  expect(haTarget("GET", "/ha/api/calendars/calendar.famille")).toEqual({ path: "/api/calendars/calendar.famille", auth: true, image: false });
  expect(haTarget("POST", "/ha/api/stt/stt.home_assistant_cloud")).toMatchObject({ auth: true });
  expect(haTarget("GET", "/ha/api/media_player_proxy/media_player.salon")).toMatchObject({ auth: false, image: true });
  expect(haTarget("GET", "/ha/api/image/serve/4f1c2b/512x512")).toMatchObject({ auth: false, image: true });
  expect(haTarget("POST", "/ha/api/calendars/calendar.famille")).toBeNull();
  expect(haTarget("GET", "/ha/api/stt/stt.home_assistant_cloud")).toBeNull();
  expect(haTarget("DELETE", "/ha/api/image/serve/4f1c2b/512x512")).toBeNull();
});

test("no way out of them", () => {
  const image = "/ha/api/image/serve/";
  for (const path of [
    "/ha/api/states", "/ha/api/calendars", "/ha/api/calendars/", "/ha/api/calendarsx/a", "/hax/api/calendars/a", "/api/calendars/a",
    `${image}../../states`, `${image}a/../b`, `${image}./a`, `${image}a//b`, `${image}a/`, `${image}..%2f..%2fstates`, `${image}..%2F..%2Fstates`,
    `${image}%2e%2e/states`, `${image}a%5cb`, `${image}a\\b`, `${image}%252e%252e/states`, `${image}a%00`, `${image}a%0d%0ab`, `${image}a%zz`, `${image}a%`, `${image}a?b`, `${image}a#b`, `${image}a b`,
  ]) expect([path, haTarget("GET", path)]).toEqual([path, null]);
});
