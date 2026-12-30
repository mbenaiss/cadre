// Photos mirrored from iCloud by the icloud module into PHOTOS_DIR, served at the size of their slot: on the small
// processor of a photo frame, decoding a 3 Mpx JPEG costs far more than downloading it.
import { existsSync, mkdirSync, readdirSync, renameSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { DATA_DIR, STATE_DIR, env } from "./env.ts";

const DIR = env("PHOTOS_DIR") || join(DATA_DIR, "photos");
const CACHE = env("PHOTOS_CACHE") || join(STATE_DIR, "photos");
const NAME = /^[0-9a-f]{24}\.(jpg|png)$/;

export interface Photo { name: string; taken: number; library: string; album: string; w: number; h: number }
type Box = { w: number; h: number; quality: number };

// Smallest size that still covers the slot once the page crops it (Bun.Image cannot crop).
const SIZES: Record<string, Box> = {
  full: { w: 1280, h: 800, quality: 82 },
  half: { w: 636, h: 800, quality: 82 },
  thumb: { w: 236, h: 236, quality: 74 },
};
export const isSize = (s: string) => s in SIZES;

export function cover(w: number, h: number, box: { w: number; h: number }) {
  const k = Math.min(1, Math.max(box.w / w, box.h / h));
  return { w: Math.round(w * k), h: Math.round(h * k) };
}

// The published bun-types do not describe Bun.Image yet.
interface Img { metadata(): Promise<{ width: number; height: number }>; resize(w: number, h: number): Img; jpeg(o: { quality: number }): Img; bytes(): Promise<Uint8Array> }
const open = (path: string): Img => new (Bun as unknown as { Image: new (f: unknown) => Img }).Image(Bun.file(path));

const dims = new Map<string, { w: number; h: number }>();
async function dimensions(name: string) {
  let d = dims.get(name);
  if (!d) {
    const m = await open(join(DIR, name)).metadata();
    dims.set(name, (d = { w: m.width, h: m.height }));
  }
  return d;
}

export async function listPhotos(): Promise<Photo[]> {
  const f = Bun.file(join(DIR, "index.json"));
  if (!(await f.exists())) return [];
  const { photos } = (await f.json()) as { photos: Omit<Photo, "w" | "h">[] };
  const out: Photo[] = [];
  for (const p of photos) {
    if (!NAME.test(p.name)) continue;
    // One unreadable file must not empty the frame.
    try { out.push({ ...p, ...(await dimensions(p.name)) }); } catch (e) { console.warn(`photo ${p.name}: ${(e as Error).message}`); }
  }
  prune(new Set(out.map((p) => p.name)));
  return out;
}

// The frame shows one slide every few seconds: one resize at a time is plenty and keeps the hub idle.
let queue: Promise<unknown> = Promise.resolve();

async function render(name: string, size: string) {
  const box = SIZES[size], cached = size === "thumb" ? join(CACHE, size, name.replace(/png$/, "jpg")) : null;
  if (cached && existsSync(cached)) return Bun.file(cached);
  const d = await dimensions(name), t = cover(d.w, d.h, box);
  // Stored photos already have the size of the screen.
  if (t.w === d.w && t.h === d.h && name.endsWith(".jpg")) return Bun.file(join(DIR, name));
  const bytes = await open(join(DIR, name)).resize(t.w, t.h).jpeg({ quality: box.quality }).bytes();
  // Only thumbnails are kept: the gallery asks for dozens at once, a slide comes back hours later.
  if (cached) {
    mkdirSync(join(CACHE, size), { recursive: true });
    await Bun.write(`${cached}.tmp`, bytes);
    renameSync(`${cached}.tmp`, cached);
  }
  return new Blob([bytes as BlobPart]);
}

export async function photoFile(name: string, size: string): Promise<Blob | null> {
  if (!NAME.test(name) || !isSize(size) || !existsSync(join(DIR, name))) return null;
  const job = queue.then(() => render(name, size));
  queue = job.catch(() => {});
  return job;
}

function prune(keep: Set<string>) {
  const stems = new Set([...keep].map((n) => n.slice(0, 24)));
  for (const name of dims.keys()) if (!keep.has(name)) dims.delete(name);
  for (const size of Object.keys(SIZES)) {
    const dir = join(CACHE, size);
    if (!existsSync(dir)) continue;
    for (const f of readdirSync(dir)) if (!stems.has(f.slice(0, 24))) unlinkSync(join(dir, f));
  }
}
