import { expect, test } from "bun:test";
import { Apple, phonesIn } from "../src/apple";
import { OfflineError, SignInError } from "../src/errors";
import { type Fetch, Session, parseSetCookie } from "../src/session";

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });
const account = (trusted: boolean) => ({ dsInfo: { dsid: "104857", hsaVersion: 2, hasICloudQualifyingDevice: true }, hsaChallengeRequired: !trusted, hsaTrustedBrowser: trusted, webservices: { ckdatabasews: { url: "https://p42-ckdatabasews.icloud.com:443" } } });

/** Answers like Apple for a two-factor account; `calls` keeps what was sent. */
function fakeApple(o: { refuseFirstInit?: boolean; badPassword?: boolean } = {}) {
  const calls: { method: string; path: string; body: any; headers: Record<string, string> }[] = [];
  let inits = 0, trusted = false;
  const fetcher: Fetch = async (url, init) => {
    const path = new URL(url).pathname;
    calls.push({ method: init.method!, path, body: init.body ? JSON.parse(String(init.body)) : null, headers: init.headers as Record<string, string> });
    if (path.endsWith("/signin/init")) {
      if (o.refuseFirstInit && inits++ === 0) return json({ serviceErrors: [{ code: "-900007" }] }, 400);
      return json({ iteration: 1000, salt: "AAECAwQFBgc=", protocol: "s2k", b: Buffer.alloc(256, 7).toString("base64"), c: "d-227-e8a1" }, 200, { scnt: "scnt-1" });
    }
    if (path.endsWith("/signin/complete")) return o.badPassword ? json({ serviceErrors: [{ code: "-20101" }] }, 401) : json({ authType: "hsa2" }, 409, { "X-Apple-Session-Token": "jeton-session", "X-Apple-ID-Session-Id": "id-session" });
    if (path.endsWith("/accountLogin")) return json(account(trusted), 200, { "Set-Cookie": "X-APPLE-WEBAUTH-TOKEN=v2; Domain=.icloud.com; Path=/; Secure" });
    if (path.endsWith("/trusteddevice/securitycode") && init.method === "POST") return calls.at(-1)!.body.securityCode.code === "482913" ? new Response(null, { status: 204 }) : json({ hasError: true, service_errors: [{ code: "-21669", message: "Incorrect verification code." }] }, 400);
    if (path.endsWith("/verify/phone/securitycode")) return json({ securityCode: { valid: calls.at(-1)!.body.securityCode.code === "482913" } }, 409);
    if (path.endsWith("/2sv/trust")) { trusted = true; return new Response(null, { status: 204, headers: { "X-Apple-TwoSV-Trust-Token": "jeton-confiance" } }); }
    return new Response(null, { status: 204 });
  };
  return { calls, apple: Apple.fresh("julie.martin@icloud.com", null, fetcher) };
}

test("signs in, refuses a wrong code, then trusts the session", async () => {
  const { apple, calls } = fakeApple({ refuseFirstInit: true });
  await apple.signIn("Lune-Bleue-42");
  expect(apple.needsCode).toBe(true);
  expect(calls.filter((c) => c.path.endsWith("/signin/init"))).toHaveLength(2);
  expect(JSON.stringify(calls)).not.toContain("Lune-Bleue");
  expect(await apple.checkCode("111111")).toBe(false);
  expect(await apple.checkCode("482913")).toBe(true);
  expect(apple.needsCode).toBe(false);
  expect(apple.saved().data.trust_token).toBe("jeton-confiance");
  expect(apple.saved().cookies.map((c) => c.name)).toEqual(["X-APPLE-WEBAUTH-TOKEN"]);
});

test("accepts an SMS code that Apple answers with 409", async () => {
  const { apple } = fakeApple();
  await apple.signIn("Lune-Bleue-42");
  expect(await apple.checkCode("000000", 1)).toBe(false);
  expect(await apple.checkCode("482913", 1)).toBe(true);
});

test("a refused password is a sign-in error", () => {
  expect(fakeApple({ badPassword: true }).apple.signIn("mauvais")).rejects.toBeInstanceOf(SignInError);
});

test("tells an outage from an expired session", async () => {
  const saved = { account: "julie.martin@icloud.com", data: { session_token: "t" }, cookies: [] };
  const resume = (f: Fetch) => Apple.fresh(saved.account, saved, f).resume();
  expect(resume(async () => { throw new TypeError("network"); })).rejects.toBeInstanceOf(OfflineError);
  expect(resume(async () => json({}, 503))).rejects.toBeInstanceOf(OfflineError);
  expect(resume(async () => json({ error: 1 }, 421))).rejects.toBeInstanceOf(SignInError);
});

test("cookies: domain, expiry and quoted values", async () => {
  expect(parseSetCookie("aasp=A1; Domain=idmsa.apple.com; Path=/; Max-Age=60", "idmsa.apple.com")).toMatchObject({ name: "aasp", value: "A1", domain: ".idmsa.apple.com" });
  const cookies = [
    parseSetCookie('X-APPLE-WEBAUTH-USER="v=1:s=0:d=104857"; Domain=.icloud.com; Path=/; Expires=Sun, 25 Jan 2099 12:00:00 GMT', "setup.icloud.com")!,
    parseSetCookie("dslang=FR-FR; Domain=apple.com; Path=/", "idmsa.apple.com")!,
  ];
  expect(cookies).toMatchObject([{ name: "X-APPLE-WEBAUTH-USER", value: '"v=1:s=0:d=104857"', domain: ".icloud.com" }, { name: "dslang", value: "FR-FR", expires: null }]);
  let sent = "";
  const s = new Session({ data: {}, cookies }, async (_, init) => { sent = (init.headers as any).Cookie; return json({}); });
  await s.request("POST", "https://setup.icloud.com/setup/ws/1/validate");
  expect(sent).toBe('X-APPLE-WEBAUTH-USER="v=1:s=0:d=104857"');
});

test("reads the trusted phones from Apple's page", () => {
  const page = (two: unknown) => `<script type="application/json" class="boot_args">${JSON.stringify({ direct: { twoSV: two } })}</script>`;
  const trustedPhoneNumbers = [{ id: 1, obfuscatedNumber: "•• •• •• •• 42" }];
  const phones = [{ id: 1, number: "•• •• •• •• 42" }];
  expect(phonesIn(page({ phoneNumberVerification: { trustedPhoneNumbers } }))).toEqual(phones);
  expect(phonesIn(page({ bridgeInitiateData: { phoneNumberVerification: { trustedPhoneNumbers } } }))).toEqual(phones);
  expect(phonesIn("<html></html>")).toEqual([]);
});
