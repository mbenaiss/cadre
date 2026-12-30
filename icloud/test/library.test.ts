import { expect, test } from "bun:test";
import { AppleError } from "../src/errors";
import { FAMILY, OWN, Photos, SHARED, photoOf } from "../src/library";

const v = (value: unknown) => ({ value });
const res = (id: string, size = 1234) => v({ downloadURL: `https://cvws.icloud-content.com/${id}`, fileChecksum: "c-" + id, size });
const master = (id: string, fields: object = {}) => ({ recordType: "CPLMaster", recordName: id, fields: { itemType: v("public.heic"), resJPEGMedRes: res(id), resJPEGMedFileType: v("public.jpeg"), ...fields } });
const asset = (id: string, fields: object = {}) => ({ recordType: "CPLAsset", recordName: "a-" + id, fields: { masterRef: v({ recordName: id }), assetDate: v(1728891300000), ...fields } });

test("picks a JPEG the wall can show", () => {
  expect(photoOf(master("A"), asset("A"))).toMatchObject({ id: "A", checksum: "c-A", size: 1234, taken: 1728891300000 });
  // An edited photo keeps its new rendition on the asset.
  expect(photoOf(master("A"), asset("A", { resJPEGMedRes: res("modifiee"), resJPEGMedFileType: v("public.jpeg") }))!.checksum).toBe("c-modifiee");
  expect(photoOf(master("film", { itemType: v("com.apple.quicktime-movie") }), asset("film"))).toBeNull();
  expect(photoOf(master("B", { resJPEGMedRes: undefined, resOriginalRes: res("B"), resOriginalFileType: v("public.heic") }), asset("B"))).toBeNull();
});

test("shared albums keep type, date and size elsewhere", () => {
  const m = { recordName: "S", fields: { resOriginalFileType: v("public.jpeg"), originalCreationDate: v(1703523000000), resJPEGMedRes: res("S", 0), resJPEGMedFileType: v("public.jpeg"), resJPEGMedFileSize: v("4321") } };
  expect(photoOf(m, { fields: {} })).toMatchObject({ size: 4321, taken: 1703523000000 });
});

/** iCloud with a Shared Photo Library, a folder, a paged album and one shared album. */
function fakeCloud(states = ["FINISHED"]) {
  const limits: number[] = [];
  const b64 = (s: string) => v(Buffer.from(s).toString("base64"));
  const answer = (url: string, body: any): any => {
    const path = new URL(url).pathname;
    if (path.endsWith("/zones/list")) return { zones: [{ zoneID: { zoneName: "PrimarySync" } }, { zoneID: { zoneName: "SharedSync-56FEE125" } }, { deleted: true, zoneID: { zoneName: "SharedSync-ancienne" } }] };
    if (path.endsWith("/webgetalbumslist")) return { albums: [{ albumguid: "G1", albumlocation: "https://p42-sharedstreams.icloud.com/1/", albumctag: "v7", attributes: { name: "Cadre" } }, { albumguid: "G2", albumlocation: "https://p42-sharedstreams.icloud.com/2/", attributes: { name: "Cadre" } }] };
    if (path.endsWith("/webgetassetcount")) return { albumassetcount: 120 };
    if (path.endsWith("/webgetassets")) return { records: Array.from({ length: +body.limit - +body.offset }, (_, i) => `S${+body.offset + i}`).flatMap((id) => [master(id), asset(id)]) };
    if (path.endsWith("/batch")) return { batch: body.batch.map(() => ({ records: [{ fields: { itemCount: v(21) } }] })) };
    if (body.query.recordType === "CheckIndexingState") {
      const state = states.length > 1 ? states.shift()! : states[0]!;
      if (state === "ATOMIC_ERROR") throw new AppleError(state, "");
      return { records: [{ fields: { state: v(state) } }] };
    }
    if (body.query.recordType === "CPLAlbumByPositionLive") {
      if (body.zoneID.zoneName !== "PrimarySync") return { records: [] };
      if (body.query.filterBy) return { records: [{ recordName: "ete", fields: { albumNameEnc: b64("Été"), albumType: v(0) } }] };
      if (!body.continuationMarker) return { records: [{ recordName: "----Root-Folder----", fields: {} }, { recordName: "bretagne", fields: { albumNameEnc: b64("Vacances en Bretagne"), albumType: v(0) } }], continuationMarker: "suite" };
      return { records: [{ recordName: "vac", fields: { albumNameEnc: b64("Vacances"), albumType: v(3) } }, { recordName: "noel", fields: { albumNameEnc: b64("Noël 24/12"), albumType: v(0) } }] };
    }
    limits.push(body.resultsLimit);
    const start = body.query.filterBy[0].fieldValue.value;
    const pages: Record<number, any[]> = { 0: [master("A"), asset("A"), asset("A")], 2: [asset("A"), master("B"), asset("B")] };
    return { records: pages[start] ?? [], syncToken: "jeton-7" };
  };
  const apple = { params: { dsid: "104857", clientId: "auth-1" }, service: (n: string) => `https://p42-${n}.icloud.com`, session: { request: async (_: string, url: string, o: any) => ({ json: answer(url, o.body) }) } };
  return { photos: new Photos(apple as any, 0), limits };
}

test("lists albums of every library, folders included", async () => {
  const { photos } = fakeCloud();
  expect([...(await photos.albums(OWN)).keys()]).toEqual(["Vacances en Bretagne", "Noël 24\u221512", "Vacances/Été", "Favorites"]);
  expect([...(await photos.albums(FAMILY)).keys()]).toEqual(["Favorites"]);
  const shared = await photos.albums(SHARED);
  expect([...shared.keys()]).toEqual(["Cadre", "Cadre (G2)"]);
  expect((await photos.counts(OWN, [...(await photos.albums(OWN)).values()])).get("Vacances en Bretagne")).toBe(21);
});

test("reads every page, with masters sent only once", async () => {
  const { photos, limits } = fakeCloud();
  const album = (await photos.albums(OWN)).get("Vacances en Bretagne")!;
  expect((await album.items()).map((i) => i.id)).toEqual(["a-A", "a-A", "a-A", "a-B"]);
  expect(await album.version()).toBe("jeton-7");
  // Apple refuses smaller limits.
  expect(Math.min(...limits)).toBeGreaterThanOrEqual(3);
  const shared = (await photos.albums(SHARED)).get("Cadre")!;
  expect(await shared.version()).toBe("v7");
  expect(new Set((await shared.items()).map((i) => i.id)).size).toBe(120);
});

test("a library that is still indexing is not an empty one", async () => {
  expect((await fakeCloud(["RUNNING", "ATOMIC_ERROR", "FINISHED"]).photos.albums(OWN)).size).toBe(4);
  expect(fakeCloud(["RUNNING"]).photos.albums(OWN)).rejects.toThrow();
});
