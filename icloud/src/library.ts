// Albums and photos of an iCloud account: the photo library (CloudKit), the Shared Photo Library
// and the shared albums.
import type { Apple } from "./apple";
import { AppleError, IndexingError } from "./errors";

// FAMILY is the iCloud Shared Photo Library; its real zone name (SharedSync-<uuid>) stays internal.
export const OWN = "PrimarySync", SHARED = "SharedAlbums", FAMILY = "SharedLibrary";
export const LIBRARIES = [OWN, SHARED, FAMILY] as const;
export type Library = (typeof LIBRARIES)[number];

export interface Photo { id: string; checksum: string; url: string; size: number; taken: number }
export interface Album {
  name: string;
  /** Changes when the album may have changed. */
  version(): Promise<string | null>;
  count(): Promise<number>;
  /** Every item, videos included: `photo` is null for what the wall cannot show. */
  items(): Promise<{ id: string; photo: Photo | null }[]>;
}

const PAGE = 100, SHARED_PAGE = 50, SHARED_AT_ONCE = 3;
const FOLDER = 3;
const ROOTS = ["----Root-Folder----", "----Project-Root-Folder----"];
const KEYS = [
  "resJPEGMedRes", "resJPEGMedFileType", "resJPEGFullRes", "resJPEGFullFileType", "resJPEGThumbRes", "resJPEGThumbFileType",
  "resOriginalRes", "resOriginalFileType", "itemType", "filenameEnc", "assetDate", "masterRef", "isDeleted", "isHidden",
];
const IMAGE_TYPE = /^public\.(heic|heif|jpeg|jpeg-xl|png|tiff|webp|avif)$|raw-image$|^com\.compuserve\.gif$/;
const IMAGE_NAME = /\.(heic|heif|png|jpe?g|jxl|webp|gif|tiff?|avif|bmp|dng)$/i;

const text = (type: string, value: unknown) => ({ type, value });
const equals = (fieldName: string, type: string, value: unknown) => ({ fieldName, comparator: "EQUALS", fieldValue: text(type, value) });

export function photoOf(master: any, asset: any): Photo | null {
  const m = master.fields, a = asset.fields;
  const type = m.itemType?.value ?? m.resOriginalFileType?.value ?? "";
  const rawName = m.filenameEnc?.value ?? "";
  const name = m.filenameEnc?.type === "STRING" ? rawName : Buffer.from(rawName, "base64").toString("utf8");
  if (!IMAGE_TYPE.test(type) && (/^(public\.mpeg-4|com\.apple\.quicktime-movie|public\.movie)$/.test(type) || !IMAGE_NAME.test(name))) return null;
  // iCloud's medium rendition is the best fit for a 1280x800 screen: already rotated, never HEIC.
  for (const prefix of ["resJPEGMed", "resJPEGFull", "resOriginal", "resJPEGThumb"]) {
    const f = a[prefix + "Res"] ? a : m;
    const res = f[prefix + "Res"]?.value, mime = f[prefix + "FileType"]?.value;
    if (!res?.downloadURL || (mime !== "public.jpeg" && mime !== "public.png")) continue;
    return {
      id: master.recordName, checksum: res.fileChecksum, url: res.downloadURL,
      // Shared albums keep the real size apart, `size` is always 0 there.
      size: Number(res.size || f[prefix + "FileSize"]?.value || 0),
      taken: Number(a.assetDate?.value ?? m.originalCreationDate?.value ?? 0),
    };
  }
  return null;
}

/** One entry per asset; `known` carries the masters of the previous page, which Apple sends once. */
function pair(records: any[], known: Map<string, any>) {
  const masters = new Map<string, any>(records.filter((r) => r.recordType === "CPLMaster").map((r) => [r.recordName, r]));
  const assets = records.filter((r) => r.recordType === "CPLAsset");
  const items = assets.flatMap((a) => {
    const id = a.fields.masterRef.value.recordName, master = masters.get(id) ?? known.get(id);
    return master ? [{ id: a.recordName ?? id, photo: photoOf(master, a) }] : [];
  });
  return { items, masters, read: assets.length };
}

export class Photos {
  #zones: Promise<any[]> | null = null;
  #indexed = new Map<string, Promise<void>>();
  #albums = new Map<Library, Promise<Map<string, Album>>>();
  constructor(private apple: Apple, private pause = 2000) {}

  albums(library: Library): Promise<Map<string, Album>> {
    let found = this.#albums.get(library);
    if (!found) {
      found = library === SHARED ? this.#sharedAlbums() : this.#zoneAlbums(library);
      this.#albums.set(library, found);
      found.catch(() => this.#albums.delete(library));
    }
    return found;
  }

  /** Counts of a whole library in few requests, for the album list. */
  async counts(library: Library, albums: Album[]): Promise<Map<string, number>> {
    if (library === SHARED) return new Map(await Promise.all(albums.map(async (a) => [a.name, await a.count()] as const)));
    const zoned = albums as ZoneAlbum[], out = new Map<string, number>();
    const chunks = Array.from({ length: Math.ceil(zoned.length / 25) }, (_, i) => zoned.slice(i * 25, i * 25 + 25));
    await Promise.all(chunks.map(async (chunk) => {
      const r = await this.#post("/internal/records/query/batch", { batch: chunk.map((a) => a.countQuery()) });
      chunk.forEach((a, i) => out.set(a.name, Number(r.batch[i].records[0].fields.itemCount.value)));
    }));
    return out;
  }

  async #post(path: string, body: unknown) {
    const query = new URLSearchParams({ ...this.apple.params, remapEnums: "true", getCurrentSyncToken: "true" });
    const url = `${this.apple.service("ckdatabasews")}/database/1/com.apple.photos.cloud/production/private${path}?${query}`;
    return (await this.apple.session.request("POST", url, { body, headers: { "Content-Type": "text/plain" } })).json;
  }

  async #zone(library: Library) {
    this.#zones ??= this.#post("/zones/list", {}).then((r) => r.zones.filter((z: any) => !z.deleted && !z.serverErrorCode && z.zoneID?.zoneName).map((z: any) => z.zoneID));
    this.#zones.catch(() => { this.#zones = null; });
    const zones = await this.#zones;
    if (library === FAMILY) return zones.find((z) => z.zoneName.startsWith("SharedSync-"));
    // Apple moved some libraries to PrimarySync1.
    return zones.find((z) => z.zoneName === OWN) ?? zones.find((z) => z.zoneName.startsWith(OWN)) ?? { zoneName: OWN };
  }

  #checkIndexed(zone: any) {
    let check = this.#indexed.get(zone.zoneName);
    if (!check) {
      check = (async () => {
        // Apple can answer RUNNING for a library that is ready, hence the second chances.
        for (let i = 0; i < 5; i++) {
          if (i) await Bun.sleep(this.pause);
          const r = await this.#post("/records/query", { query: { recordType: "CheckIndexingState" }, zoneID: zone }).catch((e) => {
            if (e instanceof AppleError && e.code === "ATOMIC_ERROR") return null;
            throw e;
          });
          if (r?.records?.[0]?.fields?.state?.value === "FINISHED") return;
        }
        throw new IndexingError();
      })();
      this.#indexed.set(zone.zoneName, check);
      check.catch(() => this.#indexed.delete(zone.zoneName));
    }
    return check;
  }

  async #folder(zone: any, parent?: string) {
    const query: any = { query: { recordType: "CPLAlbumByPositionLive", ...(parent ? { filterBy: [equals("parentId", "STRING", parent)] } : {}) }, zoneID: zone };
    const records: any[] = [], markers = new Set<string>();
    while (true) {
      const r = await this.#post("/records/query", query);
      records.push(...r.records);
      if (!r.continuationMarker || markers.has(r.continuationMarker)) return records;
      markers.add(r.continuationMarker);
      query.continuationMarker = r.continuationMarker;
    }
  }

  async #zoneAlbums(library: Library) {
    const zone = await this.#zone(library), albums = new Map<string, Album>();
    if (!zone) return albums;
    await this.#checkIndexed(zone);
    const post = (path: string, body: unknown) => this.#post(path, body);
    // Folders are joined with a slash: one inside a name becomes U+2215, which looks the same.
    const pending: { id?: string; prefix: string }[] = [{ prefix: "" }], seen = new Set<string>();
    for (let next = pending.shift(); next; next = pending.shift()) {
      for (const r of await this.#folder(zone, next.id)) {
        if (ROOTS.includes(r.recordName) || r.fields.isDeleted?.value || !r.fields.albumNameEnc) continue;
        const name = next.prefix + Buffer.from(r.fields.albumNameEnc.value, "base64").toString("utf8").replaceAll("/", "\u2215");
        if (r.fields.albumType?.value === FOLDER) {
          if (!seen.has(r.recordName)) pending.push({ id: r.recordName, prefix: name + "/" });
          seen.add(r.recordName);
        } else {
          albums.set(name, new ZoneAlbum(name, post, zone, "CPLContainerRelationLiveByAssetDate", `CPLContainerRelationNotDeletedByAssetDate:${r.recordName}`, equals("parentId", "STRING", r.recordName)));
        }
      }
    }
    // The only smart album offered: hidden and deleted photos must never reach the wall.
    albums.set("Favorites", new ZoneAlbum("Favorites", post, zone, "CPLAssetAndMasterInSmartAlbumByAssetDate", "CPLAssetInSmartAlbumByAssetDate:Favorite", equals("smartAlbum", "STRING", "FAVORITE")));
    return albums;
  }

  async #sharedAlbums() {
    const albums = new Map<string, Album>(), root = this.apple.service("sharedstreams"), { params } = this.apple;
    if (!root || !params.dsid) return albums;
    const query = new URLSearchParams(params);
    const post = async (url: string, body: unknown, timeout?: number) =>
      (await this.apple.session.request("POST", `${url}?${query}`, { body, timeout, headers: { "Content-Type": "text/plain" } })).json;
    // Apple can take more than a minute here, also on icloud.com.
    const { albums: records } = await post(`${root}/${params.dsid}/sharedstreams/webgetalbumslist`, {}, 180_000);
    for (const r of records) {
      let name = r.attributes?.name || r.albumguid;
      if (albums.has(name)) name += ` (${r.albumguid})`;
      albums.set(name, new SharedAlbum(name, (op, body) => post(`${r.albumlocation.replace(/\/$/, "")}/${op}`, { albumguid: r.albumguid, ...body }, 90_000), r.albumctag ?? null));
    }
    return albums;
  }
}

class ZoneAlbum implements Album {
  constructor(readonly name: string, private post: (path: string, body: unknown) => Promise<any>, private zone: any, private list: string, private index: string, private filter: unknown) {}

  countQuery() {
    return {
      resultsLimit: 1, zoneWide: true, zoneID: this.zone,
      query: { recordType: "HyperionIndexCountLookup", filterBy: { fieldName: "indexCountID", comparator: "IN", fieldValue: text("STRING_LIST", [this.index]) } },
    };
  }
  async count() {
    const r = await this.post("/internal/records/query/batch", { batch: [this.countQuery()] });
    return Number(r.batch[0].records[0].fields.itemCount.value);
  }
  #page(offset: number, limit: number, desiredKeys: string[]) {
    return this.post("/records/query", {
      query: { recordType: this.list, filterBy: [equals("startRank", "INT64", offset), equals("direction", "STRING", "ASCENDING"), this.filter] },
      resultsLimit: limit, desiredKeys, zoneID: this.zone,
    });
  }
  async version() {
    // Apple refuses a limit under 3 here.
    return (await this.#page(0, 4, ["recordName"])).syncToken ?? null;
  }
  async items() {
    const out: ReturnType<typeof pair>["items"] = [];
    let known = new Map<string, any>();
    for (let offset = 0; ; ) {
      const { items, masters, read } = pair((await this.#page(offset, PAGE * 2, KEYS)).records, known);
      if (!read) return out;
      out.push(...items);
      known = masters;
      offset += read;
    }
  }
}

class SharedAlbum implements Album {
  constructor(readonly name: string, private post: (op: string, body: object) => Promise<any>, private tag: string | null) {}
  async version() { return this.tag; }
  async count() { return Number((await this.post("webgetassetcount", {})).albumassetcount); }
  async items() {
    // About 17 s per 100 photos on Apple's side, hence small pages read side by side.
    const total = await this.count(), pages: number[] = [];
    for (let o = 0; o < total; o += SHARED_PAGE) pages.push(o);
    const out = await pooled(pages, SHARED_AT_ONCE, async (offset) => {
      // `limit` is the exclusive end of the range.
      const r = await this.post("webgetassets", { offset: String(offset), limit: String(Math.min(offset + SHARED_PAGE, total)), ...(this.tag ? { albumctag: this.tag } : {}) });
      return pair(r.records, new Map()).items;
    });
    return out.flat();
  }
}

export async function pooled<T, R>(items: T[], size: number, work: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (next < items.length) { const i = next++; out[i] = await work(items[i]!); }
  }));
  return out;
}
