// Opens what the dashboard sealed (dashboard/src/seal.js): it is served over plain HTTP on the LAN.
import { createDecipheriv, createPublicKey, diffieHellman, generateKeyPairSync, hkdfSync } from "node:crypto";
import { UserError } from "./errors";

const INFO = "wallframe-icloud-login-v1";
const raw = (jwk: { x?: string }) => Buffer.from(jwk.x!, "base64url");

export class Sealer {
  #pair = generateKeyPairSync("x25519");

  publicKey() {
    return raw(this.#pair.publicKey.export({ format: "jwk" })).toString("base64");
  }

  open(sealed: unknown): string {
    const pair = this.#pair;
    // One key pair per attempt, so a recorded request cannot be replayed.
    this.#pair = generateKeyPairSync("x25519");
    try {
      const { key, box } = sealed as { key: string; box: string };
      const peer = Buffer.from(key, "base64");
      const data = Buffer.from(box, "base64");
      const publicKey = createPublicKey({ key: { kty: "OKP", crv: "X25519", x: peer.toString("base64url") }, format: "jwk" });
      const shared = diffieHellman({ privateKey: pair.privateKey, publicKey });
      const salt = Buffer.concat([peer, raw(pair.publicKey.export({ format: "jwk" }))]);
      // A zero nonce is safe: the derived key encrypts this single message.
      const d = createDecipheriv("aes-256-gcm", Buffer.from(hkdfSync("sha256", shared, salt, INFO, 32)), Buffer.alloc(12));
      d.setAuthTag(data.subarray(-16));
      return Buffer.concat([d.update(data.subarray(0, -16)), d.final()]).toString("utf8");
    } catch {
      throw new UserError("bad_seal", 400);
    }
  }
}
