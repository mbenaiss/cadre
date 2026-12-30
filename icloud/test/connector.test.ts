import { afterEach, beforeEach, expect, test } from "bun:test";
import { createCipheriv, createPublicKey, diffieHellman, generateKeyPairSync, hkdfSync, randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Account, Connector, type Source } from "../src/connector";
import { OfflineError, SignInError, UserError } from "../src/errors";
import type { Album, Library, Photo } from "../src/library";
import type { SavedSession } from "../src/session";
import { Vault } from "../src/vault";

// 1x1 PNG enlarged to iCloud's medium size (portrait).
const pixel = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC", "base64");
const JPEG: Uint8Array = await new (Bun as any).Image(pixel).resize(1536, 2048).jpeg().bytes();
const photo = (id: string, checksum = "v1"): Photo => ({ id, checksum, url: `https://cvws.icloud-content.com/${id}`, size: JPEG.length, taken: 1728891300000 });

class FakeAlbum implements Album {
  listed = 0; total: number | null = null; tag: string | null = null;
  constructor(readonly name: string, public photos: (Photo | { film: string })[]) {}
  async version() { return this.tag; }
  async count() { return this.total ?? this.photos.length; }
  async items() { this.listed++; return this.photos.map((p) => ("film" in p ? { id: p.film, photo: null } : { id: p.id, photo: p })); }
}

let root: string, config: string, photos: string, shelves: Partial<Record<Library, FakeAlbum[]>>, passwords: string[], fetched: string[], resume: () => void, trusted: boolean, pushes: number;
const choose = (sources: Source[]) => writeFileSync(join(config, "sources.json"), JSON.stringify(sources));
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "wallframe-icloud-"));
  config = join(root, "config"); photos = join(root, "photos");
  mkdirSync(config); mkdirSync(photos);
  choose([{ library: "PrimarySync", album: "Cadre photo" }, { library: "SharedAlbums", album: "Cadre" }]);
  const vault = new Vault(config);
  vault.setKey(KEY);
  vault.save({ account: "julie.martin@icloud.com", data: { session_token: "jeton-session" }, cookies: [] });
  shelves = {}; passwords = []; fetched = []; resume = () => {}; trusted = true; pushes = 0;
});
afterEach(() => rmSync(root, { recursive: true }));

/** `unlocked`: the frame has already handed its key over. */
function connector(unlocked = true) {
  const account = (id: string, saved: SavedSession | null): Account => ({
    account: id, get needsCode() { return !trusted; }, get needsAnyStep() { return !trusted; },
    async resume() { resume(); }, async signIn(p) { passwords.push(p); resume(); }, async pushCode() { pushes++; },
    async phones() { return []; }, async sendSms() { return true; }, async checkCode(c) { return (trusted = c === "482913"); },
    saved: () => ({ account: id, data: { session_token: "jeton-session" }, cookies: saved?.cookies ?? [] }),
  });
  const shelf = () => ({
    albums: async (l: Library) => new Map<string, Album>((shelves[l] ?? []).map((a) => [a.name, a])),
    counts: async (_: Library, a: Album[]) => new Map(await Promise.all(a.map(async (x) => [x.name, await x.count()] as const))),
  });
  const c = new Connector({ config, photos, account, shelf, download: async (u) => { fetched.push(u); return JPEG; } });
  if (unlocked) c.vault.setKey(KEY);
  return c;
}
const shown = (): string[] => JSON.parse(readFileSync(join(photos, "index.json"), "utf8")).photos.map((p: { name: string }) => p.name);
const onDisk = () => readdirSync(config).map((f) => readFileSync(join(config, f), "latin1")).join("\n");

function seal(c: Connector, text: string) {
  const server = Buffer.from(c.sealer.publicKey(), "base64");
  const mine = generateKeyPairSync("x25519");
  const pub = Buffer.from(mine.publicKey.export({ format: "jwk" }).x!, "base64url");
  const shared = diffieHellman({ privateKey: mine.privateKey, publicKey: createPublicKey({ key: { kty: "OKP", crv: "X25519", x: server.toString("base64url") }, format: "jwk" }) });
  const e = createCipheriv("aes-256-gcm", Buffer.from(hkdfSync("sha256", shared, Buffer.concat([pub, server]), "wallframe-icloud-login-v1", 32)), Buffer.alloc(12));
  return { key: pub.toString("base64"), box: Buffer.concat([e.update(text), e.final(), e.getAuthTag()]).toString("base64") };
}
const KEY = randomBytes(32).toString("base64");
const credentials = (password: string, key = KEY) => JSON.stringify({ password, key });
const refused = async (work: () => unknown) => { try { await work(); } catch (e) { return (e as UserError).code; } return "accepted"; };

test("mirrors private and shared albums, videos left out", async () => {
  shelves = { PrimarySync: [new FakeAlbum("Cadre photo", [photo("A"), { film: "clip" }])], SharedAlbums: [new FakeAlbum("Cadre", [photo("B")])] };
  const c = connector();
  await c.runOnce();
  expect(c.state).toBe("ok");
  expect(shown()).toHaveLength(2);
  expect(c.results.map((r) => r.count)).toEqual([1, 1]);
  await c.runOnce();
  expect(fetched).toHaveLength(2);
});

test("nothing is downloaded before an album is chosen", async () => {
  rmSync(join(config, "sources.json"));
  shelves = { PrimarySync: [new FakeAlbum("Cadre photo", [photo("A")])] };
  const c = connector();
  await c.runOnce();
  expect([c.state, c.snapshot().sources, fetched]).toEqual(["no_album", [], []]);
});

test("only a copy at the size of the screen is stored", async () => {
  shelves = { PrimarySync: [new FakeAlbum("Cadre photo", [photo("A")])] };
  const c = connector();
  await c.runOnce();
  const file = Bun.file(join(photos, shown()[0]!));
  const m = await new (Bun as any).Image(file).metadata();
  expect([m.width, m.height, m.format]).toEqual([1280, 1707, "jpeg"]);
  expect(c.snapshot().bytes).toBe(file.size);
});

test("a missing album does not block the other one", async () => {
  shelves = { PrimarySync: [new FakeAlbum("Cadre photo", [photo("A")])] };
  const c = connector();
  await c.runOnce();
  expect(c.state).toBe("ok");
  expect(c.results.map((r) => r.state)).toEqual(["ok", "missing"]);
  shelves = {};
  const none = connector();
  await none.runOnce();
  expect(none.state).toBe("album_missing");
});

test("an edited photo gets a new name", async () => {
  const album = new FakeAlbum("Cadre photo", [photo("A")]);
  shelves = { PrimarySync: [album] };
  const c = connector();
  await c.runOnce();
  const before = shown();
  album.photos = [photo("A", "v2")];
  await c.runOnce(); await c.runOnce();
  expect(shown()).toHaveLength(1);
  expect(shown()).not.toEqual(before);
});

test("a removed photo leaves after two listings", async () => {
  const album = new FakeAlbum("Cadre photo", [photo("A"), photo("B")]);
  shelves = { PrimarySync: [album] };
  const c = connector();
  await c.runOnce();
  album.photos.pop();
  await c.runOnce();
  expect(shown()).toHaveLength(2);
  await c.runOnce();
  expect(shown()).toHaveLength(1);
  expect(readdirSync(photos).filter((f) => f.endsWith(".jpg"))).toHaveLength(1);
});

test("an empty answer for an album that is not empty keeps everything", async () => {
  const album = new FakeAlbum("Cadre photo", [photo("A"), photo("B")]);
  shelves = { PrimarySync: [album] };
  const c = connector();
  await c.runOnce();
  album.photos = []; album.total = 2;
  for (let i = 0; i < 3; i++) await c.runOnce();
  expect(shown()).toHaveLength(2);
  expect(c.state).toBe("error");
});

test("photos that iCloud counts but hides are reported", async () => {
  const album = new FakeAlbum("Cadre photo", [photo("A"), photo("A"), photo("B")]);
  album.total = 21;
  shelves = { PrimarySync: [album] };
  const c = connector();
  await c.runOnce();
  expect([c.state, shown().length, c.results[0]!.hidden]).toEqual(["ok", 2, 19]);
});

test("an unchanged album is not listed again", async () => {
  const album = new FakeAlbum("Cadre", [photo("B")]);
  album.tag = "v7";
  shelves = { SharedAlbums: [album] };
  const c = connector();
  await c.runOnce(); await c.runOnce();
  expect(album.listed).toBe(1);
  album.tag = "v8";
  await c.runOnce();
  expect(album.listed).toBe(2);
});

test("a failed pass keeps the photos and never sends a password", async () => {
  shelves = { PrimarySync: [new FakeAlbum("Cadre photo", [photo("A")])] };
  const c = connector();
  await c.runOnce();
  for (const [error, state] of [[new SignInError(), "login_required"], [new OfflineError(), "offline"]] as const) {
    resume = () => { throw error; };
    await c.runOnce();
    expect(c.state).toBe(state);
  }
  expect(shown()).toHaveLength(1);
  expect(passwords).toEqual([]);
});

test("several albums can be chosen, and an unselected one disappears at once", async () => {
  shelves = { PrimarySync: [new FakeAlbum("Cadre photo", [photo("A")]), new FakeAlbum("Vacances en Bretagne", [photo("T")])], SharedLibrary: [new FakeAlbum("Favorites", [photo("F")])] };
  const c = connector();
  expect((await c.albums()).map((a) => `${a.album} ${a.count}`)).toEqual(["Cadre photo 1", "Vacances en Bretagne 1", "Favorites 1"]);
  const choice: Source[] = [{ library: "PrimarySync", album: "Vacances en Bretagne" }, { library: "SharedLibrary", album: "Favorites" }];
  c.select([...choice, choice[0]]);
  await c.runOnce();
  expect(shown()).toHaveLength(2);
  c.select([choice[1]]);
  await c.runOnce();
  expect(shown()).toHaveLength(1);
  expect(await refused(() => c.select([{ library: "Autre", album: "Vacances" }]))).toBe("no_album");
});

test("signs in with a code; the password is never written", async () => {
  const c = connector();
  trusted = false;
  await c.login("paul.durand@icloud.com", seal(c, credentials("Lune-Bleue-42é")));
  expect([passwords, c.state, pushes]).toEqual([["Lune-Bleue-42é"], "code_required", 1]);
  expect(await refused(() => c.code("111111"))).toBe("wrong_code");
  expect(c.snapshot().account).toBe("ju•••@icloud.com");
  await c.code("482913");
  expect(c.snapshot().account).toBe("pa•••@icloud.com");
  for (const secret of ["Lune-Bleue", "paul.durand", "jeton-session", KEY]) expect(onDisk()).not.toContain(secret);
});

test("an expired session does not push a code on its own", async () => {
  trusted = false;
  const c = connector();
  await c.runOnce();
  expect([c.state, pushes]).toEqual(["login_required", 0]);
});

test("the session is only readable with the frame's key, asked again after a restart", async () => {
  shelves = { PrimarySync: [new FakeAlbum("Cadre photo", [photo("A")])] };
  const c = connector();
  await c.runOnce();
  expect([c.state, c.snapshot().sealed]).toEqual(["ok", true]);
  expect(readdirSync(config)).toContain("session.enc");
  expect(onDisk()).not.toContain("jeton-session");

  const restarted = connector(false);
  await restarted.runOnce();
  expect([restarted.state, restarted.snapshot().account]).toEqual(["locked", null]);
  expect(shown()).toHaveLength(1);
  expect(await refused(() => restarted.unlock(seal(restarted, randomBytes(32).toString("base64"))))).toBe("wrong_key");
  restarted.unlock(seal(restarted, KEY));
  await restarted.runOnce();
  expect([restarted.state, restarted.snapshot().account]).toEqual(["ok", "ju•••@icloud.com"]);
});

test("a sealed password cannot be replayed, and refused sign-ins are capped", async () => {
  const c = connector();
  const sealed = seal(c, credentials("Lune-Bleue-42"));
  await c.login("", sealed);
  expect(await refused(() => c.login("", sealed))).toBe("bad_seal");
  const other = connector();
  resume = () => { throw new SignInError(); };
  const codes = [];
  for (let i = 0; i < 5; i++) codes.push(await refused(() => other.login("julie.martin@icloud.com", seal(other, credentials("mauvais")))));
  expect(codes).toEqual([...Array(4).fill("bad_password"), "too_many_attempts"]);
});
