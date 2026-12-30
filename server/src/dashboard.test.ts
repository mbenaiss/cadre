import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { absoluteLinks, dashboard } from "./dashboard.ts";

const dir = mkdtempSync(join(tmpdir(), "dashboard-"));
mkdirSync(join(dir, "assets"));
writeFileSync(join(dir, "index.html"), "<title>Wallframe</title>");
writeFileSync(join(dir, "assets", "index-BPJkxH-9.js"), "export const jour = 'dimanche';");
writeFileSync(join(dir, "assets", "archivo-latin.woff2"), "police");
writeFileSync(join(dir, "api.env"), "WALLFRAME_FRAME_TOKEN=jeton-du-cadre");
const serve = await dashboard(dir);

test("the page is never cached, its assets always are", async () => {
  const page = serve("GET", "/app/index.html", null)!;
  expect(await page.text()).toBe("<title>Wallframe</title>");
  expect(page.headers.get("cache-control")).toBe("no-store");
  const js = serve("GET", "/app/assets/index-BPJkxH-9.js", null)!;
  expect(js.headers.get("cache-control")).toContain("immutable");
  // Browsers refuse a module script served with another type.
  expect(js.headers.get("content-type")).toStartWith("text/javascript");
  expect(serve("GET", "/app/assets/archivo-latin.woff2", "gzip")!.headers.get("content-type")).toBe("font/woff2");
});

test("text is compressed for those who accept it, fonts are not", async () => {
  const js = serve("GET", "/app/assets/index-BPJkxH-9.js", "gzip, deflate")!;
  expect(js.headers.get("content-encoding")).toBe("gzip");
  expect(new TextDecoder().decode(Bun.gunzipSync(new Uint8Array(await js.arrayBuffer())))).toBe("export const jour = 'dimanche';");
  expect(serve("GET", "/app/assets/archivo-latin.woff2", "gzip")!.headers.get("content-encoding")).toBeNull();
});

test("nothing else of the folder can be read", () => {
  for (const path of ["/app/api.env", "/app/assets/../api.env", "/app/", "/app/assets/", "/app/assets/%2e%2e/api.env", "/index.html"]) expect(serve("GET", path, null)).toBeNull();
  expect(serve("POST", "/app/index.html", null)).toBeNull();
});

test("the links of the page are rewritten for a valid Host only", () => {
  const html = '<script src="./assets/index-BPJkxH-9.js"></script>';
  expect(absoluteLinks(html, "192.0.2.10:8787")).toBe('<script src="http://192.0.2.10:8787/app/assets/index-BPJkxH-9.js"></script>');
  expect(absoluteLinks(html, "[2001:db8::1]:8787")).toContain('"http://[2001:db8::1]:8787/app/assets/');
  expect(absoluteLinks(html, "wallframe.example.org", true)).toContain('"https://wallframe.example.org/app/assets/');
  for (const host of [null, "", 'a"><script>', "a b", "a/b", "a@b", "a:port", "a:8787:1", "-a", "$&", "a\nb"]) expect(absoluteLinks(html, host)).toBe(html);
});
