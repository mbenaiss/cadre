import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LastSeen } from "./last-seen.ts";

test("a browser counts, the command line does not, and a restart remembers", () => {
  const dir = mkdtempSync(join(tmpdir(), "cadre-seen-")), file = join(dir, "last-seen");
  let now = Date.parse("2026-11-14T07:30:00Z");
  const seen = new LastSeen(file, () => now);
  seen.record("Bun/1.4.2");
  seen.record(null);
  expect(seen.at).toBeNull();
  seen.record("Mozilla/5.0 (Linux; Android 6.0.1)");
  expect(seen.at).toBe("2026-11-14T07:30:00.000Z");
  now += 60_000;
  seen.record("Mozilla/5.0 (Linux; Android 6.0.1)");
  expect(seen.at).toBe("2026-11-14T07:31:00.000Z");
  expect(readFileSync(file, "utf8")).toBe("2026-11-14T07:30:00.000Z");
  expect(new LastSeen(file).at).toBe("2026-11-14T07:30:00.000Z");
  rmSync(dir, { recursive: true });
});
