// Keeps the Apple session, lists the albums and mirrors the chosen ones into the photos folder.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Apple } from "./apple";
import { UserError, classify, errorName } from "./errors";
import { type Album, FAMILY, LIBRARIES, type Library, OWN, type Photo, Photos, SHARED, pooled } from "./library";
import { Sealer } from "./seal";
import type { SavedSession } from "./session";
import { shrink } from "./shrink";
import { Vault } from "./vault";

const ALBUMS_TTL = 600_000, RELIST_AFTER = 6 * 3600_000;
const LOGIN_LIMIT = 4, LOGIN_WINDOW = 3600_000, CODE_WINDOW = 600_000;

export interface Source { library: Library; album: string }
interface Shown extends Source { name: string; taken: number }
interface Wanted extends Shown { url: string; size: number }
interface Listing { photos: Wanted[]; hidden: number }

/** What the connector needs from Apple; replaced by a fake in the tests. */
export interface Account {
  account: string;
  needsCode: boolean;
  needsAnyStep: boolean;
  resume(): Promise<void>;
  signIn(password: string): Promise<void>;
  pushCode(): Promise<void>;
  phones(): Promise<{ id: number; number: string }[]>;
  sendSms(phone: number): Promise<boolean>;
  checkCode(code: string, phone?: number): Promise<boolean>;
  saved(): SavedSession;
}
export interface Shelf { albums(library: Library): Promise<Map<string, Album>>; counts(library: Library, albums: Album[]): Promise<Map<string, number>> }
export interface Options {
  config: string; photos: string; interval?: number; max?: number;
  account?: (account: string, saved: SavedSession | null) => Account;
  shelf?: (account: Account) => Shelf;
  download?: (url: string) => Promise<Uint8Array>;
}

const mask = (id: string) => { const [name = "", domain] = id.split("@"); return `${name.slice(0, 2)}•••${domain ? "@" + domain : ""}`; };
const same = (a: Source, b: Source) => a.library === b.library && a.album === b.album;
const log = (...a: unknown[]) => console.warn(...a);

async function fetchPhoto(url: string) {
  // Signed URLs: no session cookie involved.
  const r = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return new Uint8Array(await r.arrayBuffer());
}

export class Connector {
  readonly sealer = new Sealer();
  readonly vault: Vault;
  state = "starting";
  syncedAt: string | null = null;
  bytes = 0;
  progress: { done: number; total: number } | null = null;
  results: (Source & { state: string; count: number; hidden: number })[] = [];
  #o: Required<Options>;
  #account: Account | null = null;
  #shelf: Shelf | null = null;
  #pending: Account | null = null;
  #pendingKey = "";
  #pendingSince = 0;
  #logins: number[] = [];
  #albums: { at: number; list: (Source & { count: number | null })[] } | null = null;
  #listings = new Map<string, { at: number; version: string | null; listing: Listing }>();
  #missing = new Set<string>();
  #queue: Promise<unknown> = Promise.resolve();
  #wake: () => void = () => {};
  #woken = false;

  constructor(options: Options) {
    this.#o = {
      interval: 900, max: 1500, download: fetchPhoto,
      account: (id, saved) => Apple.fresh(id, saved), shelf: (a) => new Photos(a as Apple), ...options,
    };
    this.vault = new Vault(options.config);
  }

  get sources(): Source[] { return this.#json(join(this.#o.config, "sources.json"), []); }

  snapshot() {
    const account = this.#account?.account ?? this.vault.load()?.account;
    return {
      state: this.state, account: account ? mask(account) : null, syncedAt: this.syncedAt, progress: this.progress, bytes: this.bytes, interval: this.#o.interval,
      // The frame offers its key as long as the session is not stored encrypted.
      sealed: this.vault.sealed,
      sources: this.results.length ? this.results : this.sources.map((s) => ({ ...s, state: "unknown", count: 0, hidden: 0 })),
    };
  }

  // iCloud calls share one cookie jar: a sync and a sign-in never run at the same time.
  #alone<T>(work: () => Promise<T>): Promise<T> {
    const run = this.#queue.then(work, work);
    this.#queue = run.catch(() => {});
    return run;
  }
  #json<T>(path: string, fallback: T): T { try { return JSON.parse(readFileSync(path, "utf8")); } catch { return fallback; } }
  #write(path: string, data: string | Uint8Array) { writeFileSync(path + ".tmp", data, { mode: 0o600 }); renameSync(path + ".tmp", path); }
  #setState(state: string) { this.state = state; }

  // ---------------------------------------------------------------- session
  unlock(sealed: unknown) {
    const key = this.sealer.open(sealed);
    if (!this.vault.setKey(key)) throw new UserError("wrong_key", 403);
    if (this.#account) this.vault.save(this.#account.saved());
    this.syncNow();
    return this.snapshot();
  }

  async #connect(): Promise<Shelf> {
    if (this.vault.locked) throw new UserError("locked");
    const saved = this.#account?.saved() ?? this.vault.load();
    if (!saved) throw new UserError("login_required");
    // No password here: a refused sign-in must never be retried on its own (account lockout).
    const account = this.#o.account(saved.account, saved);
    await account.resume();
    if (account.needsCode || account.needsAnyStep) throw new UserError("login_required");
    return this.#use(account);
  }
  #use(account: Account) {
    this.#account = account;
    this.vault.save(account.saved());
    return (this.#shelf = this.#o.shelf(account));
  }

  async login(id: unknown, sealed: unknown) {
    const saved = this.#account?.saved() ?? this.vault.load();
    const account = String(id ?? "").trim() || saved?.account || "";
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(account)) throw new UserError("bad_account", 400);
    this.#logins = this.#logins.filter((t) => Date.now() - t < LOGIN_WINDOW);
    if (this.#logins.length >= LOGIN_LIMIT) throw new UserError("too_many_attempts", 429);
    let secret: { password?: string; key?: string };
    try { secret = JSON.parse(this.sealer.open(sealed)); } catch { throw new UserError("bad_seal", 400); }
    const { password, key } = secret;
    if (!password || Buffer.from(String(key ?? ""), "base64").length !== 32) throw new UserError("bad_seal", 400);
    this.#logins.push(Date.now());
    return this.#alone(async () => {
      const apple = this.#o.account(account, saved);
      try {
        await apple.signIn(password);
      } catch (e) {
        log("sign-in refused:", errorName(e));
        throw classify(e) === "offline" ? new UserError("offline", 502) : new UserError("bad_password", 401);
      }
      this.#pendingKey = key!;
      if (apple.needsCode) {
        this.#pending = apple;
        this.#pendingSince = Date.now();
        await apple.pushCode();
        this.#setState("code_required");
      } else if (apple.needsAnyStep) throw new UserError("unsupported_2sa");
      else this.#signedIn(apple);
      return this.snapshot();
    });
  }

  #waiting() { if (!this.#pending) throw new UserError("no_login_pending"); return this.#pending; }
  phones() { return this.#alone(() => this.#waiting().phones()); }
  sendSms(phone: unknown) {
    return this.#alone(async () => {
      if (!(await this.#waiting().sendSms(Number(phone)))) throw new UserError("sms_refused", 502);
      return { ok: true };
    });
  }
  code(code: unknown, phone?: unknown) {
    if (!/^\d{6}$/.test(String(code ?? ""))) throw new UserError("bad_code", 400);
    return this.#alone(async () => {
      const apple = this.#waiting();
      let ok: boolean;
      try {
        ok = await apple.checkCode(String(code), phone == null ? undefined : Number(phone));
      } catch (e) {
        log("code check failed:", errorName(e));
        throw new UserError(classify(e) === "offline" ? "offline" : "login_expired", 502);
      }
      if (!ok) throw new UserError("wrong_code", 401);
      this.#signedIn(apple);
      return this.snapshot();
    });
  }
  #signedIn(apple: Account) {
    this.vault.replaceKey(this.#pendingKey);
    this.#pendingKey = "";
    this.#use(apple);
    this.#pending = null; this.#logins = []; this.#albums = null;
    this.#listings.clear();
    this.#setState("syncing");
    this.syncNow();
  }

  // ---------------------------------------------------------------- albums
  async albums() {
    if (!this.#albums || Date.now() - this.#albums.at > ALBUMS_TTL) {
      await this.#alone(async () => {
        if (this.#albums && Date.now() - this.#albums.at < ALBUMS_TTL) return;
        try {
          const shelf = this.#shelf ?? (await this.#connect());
          const lists = await Promise.all(LIBRARIES.map(async (library) => {
            const found = [...(await shelf.albums(library)).values()];
            // The counts are a comfort: the albums can be chosen without them.
            const counts = await shelf.counts(library, found).catch((e) => { log("counts failed:", errorName(e)); return new Map<string, number>(); });
            return found.map((a) => ({ library, album: a.name, count: counts.get(a.name) ?? null }));
          }));
          this.#albums = { at: Date.now(), list: lists.flat() };
        } catch (e) {
          this.#shelf = null;
          throw e instanceof UserError ? e : new UserError(classify(e), 502);
        }
      });
    }
    return this.#albums!.list;
  }

  select(sources: unknown) {
    const clean: Source[] = [];
    for (const s of Array.isArray(sources) ? sources : []) {
      if (!LIBRARIES.includes(s?.library) || typeof s.album !== "string" || !s.album) continue;
      if (!clean.some((c) => same(c, s))) clean.push({ library: s.library, album: s.album });
    }
    if (!clean.length) throw new UserError("no_album", 400);
    this.#write(join(this.#o.config, "sources.json"), JSON.stringify(clean));
    this.results = [];
    this.syncNow();
    return this.snapshot();
  }

  // ---------------------------------------------------------------- sync
  #has(name: string) { return existsSync(join(this.#o.photos, name)); }

  async #list(shelf: Shelf, source: Source): Promise<Listing | null> {
    const album = (await shelf.albums(source.library)).get(source.album);
    if (!album) return null;
    const key = `${source.library}/${source.album}`, known = this.#listings.get(key);
    const version = await album.version().catch((e) => { log("version check failed:", errorName(e)); return null; });
    if (version && known?.version === version && Date.now() - known.at < RELIST_AFTER && known.listing.photos.every((p) => this.#has(p.name))) return known.listing;
    const [total, items] = await Promise.all([album.count(), album.items()]);
    // iCloud repeats photos across pages when an album has gaps, hence the ids.
    const unique = new Map<string, Photo | null>();
    for (const i of items) if (!unique.has(i.id)) unique.set(i.id, i.photo);
    if (total && !unique.size && known?.listing.photos.length) throw new Error("empty listing for an album that is not empty");
    const photos = [...unique.values()].flatMap((p) => p ? [{
      // The checksum is part of the name: an edited photo gets a new URL, so caches never go stale.
      name: createHash("sha256").update(`${source.library}/${p.id}/${p.checksum}`).digest("hex").slice(0, 24) + ".jpg",
      taken: p.taken, ...source, url: p.url, size: p.size,
    }] : []);
    // In a private album iCloud counts the photos kept in the Shared Photo Library but never
    // returns them: worth telling, not an error.
    const listing = { photos, hidden: source.library === OWN ? Math.max(0, total - unique.size) : 0 };
    this.#listings.set(key, { at: Date.now(), version, listing });
    return listing;
  }

  async #download(p: Wanted) {
    const data = await this.#o.download(p.url);
    if (p.size && data.length !== p.size) throw new Error("truncated download");
    this.#write(join(this.#o.photos, p.name), await shrink(data));
  }

  #published(): Shown[] { return this.#json(join(this.#o.photos, "index.json"), { photos: [] as Shown[] }).photos; }
  #publish(...groups: Shown[][]) {
    const photos = new Map<string, Shown>();
    for (const { name, taken, library, album } of groups.flat()) if (this.#has(name)) photos.set(name, { name, taken, library, album });
    this.#write(join(this.#o.photos, "index.json"), JSON.stringify({ photos: [...photos.values()].sort((a, b) => b.taken - a.taken) }));
  }

  async sync(): Promise<string> {
    const previous = this.#published(), sources = this.sources;
    if (!sources.length) { await this.#alone(async () => { await this.#connect(); }); return "no_album"; }
    const wanted = new Map<string, Wanted>(), kept: Shown[] = [];
    const results: typeof this.results = [];
    let failed: unknown = null;
    await this.#alone(async () => {
      const shelf = await this.#connect();
      const listed = await Promise.all(sources.map((s) => this.#list(shelf, s).catch((e) => { failed ??= e; log("listing failed:", errorName(e)); return classify(e); })));
      listed.forEach((l, i) => {
        const source = sources[i]!, photos = l && typeof l === "object" ? l.photos : null;
        results.push({ ...source, state: typeof l === "string" ? l : !photos ? "missing" : photos.length ? "ok" : "empty", count: photos?.length ?? 0, hidden: l && typeof l === "object" ? l.hidden : 0 });
        for (const p of photos ?? []) if (!wanted.has(p.name)) wanted.set(p.name, p);
        // Not listed this time: what the frame already has from this album stays.
        if (!photos) kept.push(...previous.filter((p) => same(p, source)));
      });
    });
    const show = [...wanted.values()].sort((a, b) => b.taken - a.taken).slice(0, this.#o.max);
    const names = new Set(show.map((p) => p.name));

    const todo = show.filter((p) => !this.#has(p.name));
    this.progress = todo.length ? { done: 0, total: todo.length } : null;
    let errors = 0;
    await pooled(todo, 3, async (p) => {
      await this.#download(p).catch((e) => { errors++; log("download failed:", errorName(e)); });
      // New photos show up on the frame while a large first sync is still running.
      if (++this.progress!.done % 20 === 0) this.#publish(previous, show);
    });
    this.progress = null;

    const missing = new Set<string>(), keptNames = new Set(kept.map((p) => p.name));
    for (const p of previous) {
      if (names.has(p.name) || keptNames.has(p.name) || !sources.some((s) => same(s, p))) continue;
      // A half-indexed library can hide photos for one pass: only drop after two in a row.
      if (!this.#missing.has(p.name)) { missing.add(p.name); kept.push(p); }
    }
    this.#missing = missing;
    this.#publish(show, kept);
    const listed = new Set(this.#published().map((p) => p.name));
    for (const f of readdirSync(this.#o.photos)) if (/^[0-9a-f]{24}\.(jpg|png)(\.tmp)?$/.test(f) && !listed.has(f)) rmSync(join(this.#o.photos, f));

    this.bytes = [...listed].reduce((sum, name) => sum + statSync(join(this.#o.photos, name)).size, 0);
    this.results = results;
    this.syncedAt = new Date().toISOString();
    if (failed) return classify(failed);
    if (errors) return "error";
    return results.some((r) => r.state !== "missing") ? "ok" : "album_missing";
  }

  async runOnce() {
    // An abandoned sign-in must not stop the photos for good.
    if (this.#pending && Date.now() - this.#pendingSince < CODE_WINDOW) return;
    this.#pending = null;
    if (this.state !== "ok") this.#setState("syncing");
    let state: string;
    try { state = await this.sync(); } catch (e) {
      state = classify(e);
      if (!(e instanceof UserError)) log("sync failed:", errorName(e));
    }
    this.progress = null;
    if (!this.#pending) this.#setState(state);
  }
  async runForever() {
    while (true) {
      this.#woken = false;
      await this.runOnce();
      if (!this.#woken) await Promise.race([Bun.sleep(this.#o.interval * 1000), new Promise<void>((r) => { this.#wake = r; })]);
    }
  }
  syncNow() { this.#woken = true; this.#wake(); return this.snapshot(); }
}
