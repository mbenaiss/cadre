// iCloud keeps the originals: the server only stores what a 1280x800 screen can show.
const SCREEN = { w: 1280, h: 800 }, QUALITY = 82;

// The published bun-types do not describe Bun.Image yet.
interface Img { metadata(): Promise<{ width: number; height: number }>; resize(w: number, h: number): Img; jpeg(o: { quality: number }): Img; bytes(): Promise<Uint8Array> }
const open = (data: Uint8Array): Img => new (Bun as unknown as { Image: new (d: unknown) => Img }).Image(data);

// Downloads run side by side, but a decoded photo takes tens of MB: one at a time.
let queue: Promise<unknown> = Promise.resolve();
export function shrink(data: Uint8Array): Promise<Uint8Array> {
  const job = queue.then(() => reduce(data));
  queue = job.catch(() => {});
  return job;
}

/** Smallest JPEG that still covers the screen, upright and without its metadata (GPS position included). */
async function reduce(data: Uint8Array): Promise<Uint8Array> {
  const { width, height } = await open(data).metadata();
  const k = Math.min(1, Math.max(SCREEN.w / width, SCREEN.h / height));
  return open(data).resize(Math.round(width * k), Math.round(height * k)).jpeg({ quality: QUALITY }).bytes();
}
