// Sign-in to iCloud (password proof, two-factor code, trusted session).
import { AppleError, OfflineError, SignInError, UserError } from "./errors";
import { type Fetch, type SavedSession, Session } from "./session";
import { startSrp } from "./srp";

const ROOT = "https://idmsa.apple.com";
const AUTH = ROOT + "/appleauth/auth";
const SETUP = "https://setup.icloud.com/setup/ws/1";
const HOME = "https://www.icloud.com";
const WIDGET = "d39ba9916b7251055b22c7f910e2ea796ee65e98b2ddecea8f5dde8d9d1a815d";
const WRONG_CODE = "-21669";
const FIRST_INIT_REFUSED = "-900007";

export interface Phone { id: number; number: string }

export function phonesIn(html: string): Phone[] {
  for (const [, attrs, body] of html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)) {
    if (!/type="application\/json"/.test(attrs!) || !/class="boot_args"/.test(attrs!)) continue;
    try {
      const two = JSON.parse(body!)?.direct?.twoSV ?? {};
      const listed = two.phoneNumberVerification?.trustedPhoneNumbers;
      const list = listed?.length ? listed : (two.bridgeInitiateData?.phoneNumberVerification?.trustedPhoneNumbers ?? []);
      return list.filter((p: any) => p.id != null && p.obfuscatedNumber).map((p: any) => ({ id: p.id, number: p.obfuscatedNumber }));
    } catch { /* not the block we are looking for */ }
  }
  return [];
}

export class Apple {
  private info: any = {};
  constructor(readonly account: string, readonly session: Session) {}

  static fresh(account: string, previous: SavedSession | null, fetcher?: Fetch) {
    // Same account: the trust token avoids a new code when Apple still accepts it.
    return new Apple(account, new Session(previous?.account === account ? previous : null, fetcher));
  }

  saved(): SavedSession { return { account: this.account, data: this.session.data, cookies: this.session.cookies }; }

  get #untrusted() { return !!this.info.hsaChallengeRequired || !this.info.hsaTrustedBrowser; }
  get needsCode() { const d = this.info.dsInfo ?? {}; return d.hsaVersion === 2 && !!d.hasICloudQualifyingDevice && this.#untrusted; }
  get needsAnyStep() { return (this.info.dsInfo?.hsaVersion ?? 0) >= 1 && this.#untrusted; }
  service(name: string): string | undefined { return this.info.webservices?.[name]?.url; }
  get params() {
    return { clientBuildNumber: "2522Project44", clientMasteringNumber: "2522B2", clientId: this.session.data.client_id!, dsid: String(this.info.dsInfo?.dsid ?? "") };
  }

  /** Reuses the stored session. Never sends a password, so it can run unattended. */
  async resume() {
    if (!this.session.data.session_token) throw new SignInError();
    try {
      this.info = (await this.session.request("POST", `${SETUP}/validate`, { body: "null" })).json ?? {};
    } catch (e) {
      if (e instanceof OfflineError) throw e;
      throw new SignInError();
    }
    if (!this.info.dsInfo) throw new SignInError();
  }

  async signIn(password: string) {
    try {
      await this.#prove(password);
      await this.#exchange();
    } catch (e) {
      if (e instanceof OfflineError || e instanceof SignInError) throw e;
      throw new SignInError();
    }
  }

  async #prove(password: string) {
    let srp!: ReturnType<typeof startSrp>, headers!: Record<string, string>, challenge: any;
    // Apple can refuse the first init of an account and accept one sent straight after.
    for (let attempt = 0; attempt < 2; attempt++) {
      srp = startSrp(this.account);
      headers = this.#headers({ Origin: ROOT, Referer: ROOT + "/" });
      const r = await this.session.request("POST", `${AUTH}/signin/init`, { headers, body: { a: srp.a, accountName: this.account, protocols: ["s2k", "s2k_fo"] } });
      const refusedOnce = r.status === 400 && r.json?.serviceErrors?.some?.((e: any) => e.code === FIRST_INIT_REFUSED);
      if (refusedOnce && attempt === 0) continue;
      if (!r.ok || !r.json?.salt) throw new SignInError();
      challenge = r.json;
      break;
    }
    const trust = this.session.data.trust_token;
    const r = await this.session.request("POST", `${AUTH}/signin/complete?isRememberMeEnabled=true`, {
      headers, body: { accountName: this.account, c: challenge.c, ...srp.answer(password, challenge), rememberMe: true, trustTokens: trust ? [trust] : [] },
    });
    // 409: a code is needed. 412: account without two-factor authentication.
    if (r.status === 412) await this.session.request("POST", `${AUTH}/repair/complete`, { headers: this.#headers(), body: {} });
    else if (r.status >= 400 && r.status !== 409) throw new SignInError();
  }

  async #exchange() {
    const d = this.session.data;
    const r = await this.session.request("POST", `${SETUP}/accountLogin`, {
      body: { accountCountryCode: d.account_country ?? null, dsWebAuthToken: d.session_token ?? null, extended_login: true, trustToken: d.trust_token ?? "" },
    });
    if (!r.json?.dsInfo) throw new SignInError();
    this.info = r.json;
  }

  async pushCode() {
    await this.session.request("PUT", `${AUTH}/verify/trusteddevice/securitycode`, { headers: this.#headers({ Accept: "application/json" }) }).catch(() => {});
  }

  async phones(): Promise<Phone[]> {
    const r = await this.session.request("GET", AUTH, { headers: this.#phoneHeaders(), bare: true });
    return r.ok ? phonesIn(r.text) : [];
  }

  async sendSms(phone: number) {
    const r = await this.session.request("PUT", `${AUTH}/verify/phone`, { headers: this.#phoneHeaders(true), body: { phoneNumber: { id: phone }, mode: "sms" }, bare: true });
    return r.ok;
  }

  async checkCode(code: string, phone?: number): Promise<boolean> {
    if (phone === undefined) {
      try {
        await this.session.request("POST", `${AUTH}/verify/trusteddevice/securitycode`, { headers: this.#headers({ Accept: "application/json" }), body: { securityCode: { code } } });
      } catch (e) {
        if (e instanceof AppleError && e.code === WRONG_CODE) return false;
        throw e;
      }
    } else {
      const r = await this.session.request("POST", `${AUTH}/verify/phone/securitycode`, {
        headers: { ...this.#phoneHeaders(true), Accept: "application/json; charset=utf-8" }, body: { phoneNumber: { id: phone }, securityCode: { code }, mode: "sms" }, bare: true,
      });
      const s = r.json?.securityCode;
      if (s?.tooManyCodesValidated || s?.securityCodeLocked) return false;
      // Apple can answer a correct SMS code with 409 and `valid: true`.
      if (!(r.ok ? s?.valid !== false : s?.valid === true)) return false;
    }
    await this.session.request("GET", `${AUTH}/2sv/trust`, { headers: this.#headers() });
    await this.#exchange();
    if (this.needsAnyStep) throw new UserError("login_expired");
    return true;
  }

  #oauth() {
    return {
      "X-Apple-OAuth-Client-Id": WIDGET, "X-Apple-OAuth-Client-Type": "firstPartyAuth", "X-Apple-OAuth-Redirect-URI": HOME,
      "X-Apple-OAuth-Require-Grant-Code": "true", "X-Apple-OAuth-State": this.session.data.client_id!, "X-Apple-Widget-Key": WIDGET,
      ...(this.session.data.scnt ? { scnt: this.session.data.scnt } : {}),
      ...(this.session.data.session_id ? { "X-Apple-ID-Session-Id": this.session.data.session_id } : {}),
    };
  }
  #phoneHeaders(json = false): Record<string, string> {
    return { ...this.#oauth(), ...(json ? { "Content-Type": "application/json; charset=utf-8" } : {}) };
  }
  #headers(extra: Record<string, string> = {}): Record<string, string> {
    return {
      Accept: "application/json, text/javascript", "Content-Type": "application/json", ...this.#oauth(),
      "X-Apple-OAuth-Response-Mode": "web_message", "X-Apple-OAuth-Response-Type": "code",
      // Apple refuses the sign-in with 503 without it since December 2026.
      "X-Apple-Frame-Id": this.session.data.client_id!, ...extra,
    };
  }
}
