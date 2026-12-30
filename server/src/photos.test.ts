import { afterAll, beforeAll, expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "wallframe-photos-"));
process.env.PHOTOS_DIR = join(dir, "photos");
process.env.PHOTOS_CACHE = join(dir, "cache");
const { cover, listPhotos, photoFile } = await import("./photos.ts");

const beach = "a1b2c3d4e5f60718293a4b5c.jpg";
const lake = "0f1e2d3c4b5a69788796a5b4.png";
// 1x1 PNG, enlarged by Bun.Image into realistic sizes.
const pixel = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC", "base64");
const make = (w: number, h: number, kind: "jpeg" | "png") => new (Bun as any).Image(pixel).resize(w, h)[kind]().bytes();
const index = (names: string[]) => Bun.write(join(dir, "photos/index.json"), JSON.stringify({ photos: names.map((name) => ({ name, taken: 1728891305000, library: "SharedAlbums", album: "Cadre" })) }));

beforeAll(async () => {
  await Bun.write(join(dir, "photos", beach), await make(1536, 2048, "jpeg"));
  await Bun.write(join(dir, "photos", lake), await make(2048, 1536, "png"));
  await index([beach, lake]);
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

test("cover fills the slot without enlarging", () => {
  expect(cover(1536, 2048, { w: 636, h: 800 })).toEqual({ w: 636, h: 848 });
  expect(cover(1536, 2730, { w: 636, h: 800 })).toEqual({ w: 636, h: 1130 });
  expect(cover(4032, 1200, { w: 1280, h: 800 })).toEqual({ w: 2688, h: 800 });
  expect(cover(640, 480, { w: 1280, h: 800 })).toEqual({ w: 640, h: 480 });
});

test("lists photos with their dimensions and skips unreadable files", async () => {
  await Bun.write(join(dir, "photos/ffffffffffffffffffffffff.jpg"), "truncated");
  await index([beach, lake, "ffffffffffffffffffffffff.jpg", "../api.env"]);
  expect((await listPhotos()).map((p) => [p.name, p.w, p.h])).toEqual([[beach, 1536, 2048], [lake, 2048, 1536]]);
});

test("resizes to the slot, serves JPEG and keeps no copy of a slide", async () => {
  const m = await new (Bun as any).Image(await photoFile(beach, "half")).metadata();
  expect([m.width, m.height, m.format]).toEqual([636, 848, "jpeg"]);
  const png = await new (Bun as any).Image(await photoFile(lake, "full")).metadata();
  expect([png.width, png.height, png.format]).toEqual([1280, 960, "jpeg"]);
  expect(existsSync(join(dir, "cache"))).toBe(false);
});

test("a photo stored at the size of the screen is sent as it is", async () => {
  const quay = "00112233445566778899aabb.jpg";
  await Bun.write(join(dir, "photos", quay), await make(1280, 800, "jpeg"));
  expect(await (await photoFile(quay, "full"))!.bytes()).toEqual(await Bun.file(join(dir, "photos", quay)).bytes());
});

test("refuses unknown sizes, unknown photos and paths", async () => {
  expect(await photoFile(beach, "original")).toBeNull();
  expect(await photoFile("000000000000000000000000.jpg", "full")).toBeNull();
  expect(await photoFile("../../state/homelab.json", "full")).toBeNull();
});

test("forgets the variants of removed photos", async () => {
  await photoFile(beach, "thumb");
  const cached = join(dir, "cache/thumb", beach);
  expect(existsSync(cached)).toBe(true);
  await index([lake]);
  await listPhotos();
  expect(existsSync(cached)).toBe(false);
});
