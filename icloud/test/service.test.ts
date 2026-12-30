import { expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.CONFIG_DIR = mkdtempSync(join(tmpdir(), "config-"));
process.env.PHOTOS_DIR = mkdtempSync(join(tmpdir(), "photos-"));
const { handle, icloudAction } = await import("../src/service");

test("only the known actions, each with its method", () => {
  expect(icloudAction("GET", "/icloud/albums")).toBe("GET albums");
  expect(icloudAction("POST", "/icloud/code")).toBe("POST code");
  expect(icloudAction("GET", "/icloud/login")).toBeNull();
  expect(icloudAction("POST", "/icloud/state")).toBeNull();
  expect(icloudAction("GET", "/icloud/../photos")).toBeNull();
  expect(icloudAction("GET", "/icloud/constructor")).toBeNull();
});

test("answers with the status and the code the frame expects", async () => {
  expect(await handle("GET state")).toMatchObject({ status: 200, data: { account: null, sealed: false } });
  expect(await handle("POST login", '{"account":"Julie Martin"}')).toEqual({ status: 400, data: { error: "bad_account" } });
  expect(await handle("POST login", "{pas du json")).toEqual({ status: 400, data: { error: "bad_request" } });
});
