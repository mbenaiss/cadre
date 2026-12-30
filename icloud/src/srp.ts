// SRP-6a as Apple uses it: RFC 5054 2048-bit group, SHA-256, no username in x, PBKDF2 password.
import { createHash, pbkdf2Sync, randomBytes } from "node:crypto";

const N_HEX =
  "ac6bdb41324a9a9bf166de5e1389582faf72b6651987ee07fc3192943db56050a37329cbb4a099ed8193e0757767a13dd52312ab4b03310dcd7f48a9da04fd50e8083969edb767b0cf6095179a163ab3661a05fbd5faaae82918a9962f0b93b855f97993ec975eeaa80d740adbf4ff747359d041d5c33ea71d281e446b14773bca97b43a23fb801676bd207a436c6481f1d2b9078717461a5b9d32e688f87748544523b524b0d57d5ea77a2775d2ecfa032cfbdbf52fb3786160279004e57ae6af874e7303ce53299ccc041c7bc308d82a5698f3a8d0c38271ae35f8e9dbfbb694b5c803d89f7ae435de236d525f54759b65e372fcd68ef20fa7111f9e4aff73";
const N = BigInt("0x" + N_HEX);
const G = 2n;

const int = (b: Uint8Array) => BigInt("0x" + (Buffer.from(b).toString("hex") || "0"));
const bytes = (n: bigint) => {
  const hex = n.toString(16);
  return Buffer.from(hex.length % 2 ? "0" + hex : hex, "hex");
};
const pad = (b: Buffer) => Buffer.concat([Buffer.alloc(256 - b.length), b]);
const sha = (...parts: Uint8Array[]) => {
  const h = createHash("sha256");
  for (const p of parts) h.update(p);
  return h.digest();
};
const mod = (n: bigint) => ((n % N) + N) % N;
function pow(base: bigint, exp: bigint) {
  let result = 1n;
  for (base = mod(base); exp > 0n; exp >>= 1n) {
    if (exp & 1n) result = (result * base) % N;
    base = (base * base) % N;
  }
  return result;
}

export interface Challenge { salt: string; b: string; iteration: number; protocol: string }

export function startSrp(account: string, secret: Uint8Array = randomBytes(256)) {
  const a = int(secret);
  const A = pow(G, a);
  return {
    a: bytes(A).toString("base64"),
    answer(password: string, c: Challenge) {
      const salt = Buffer.from(c.salt, "base64");
      const B = int(Buffer.from(c.b, "base64"));
      if (B % N === 0n) throw new Error("unsafe SRP challenge");
      const digest = sha(Buffer.from(password));
      const p = pbkdf2Sync(c.protocol === "s2k_fo" ? digest.toString("hex") : digest, salt, c.iteration, 32, "sha256");
      const k = int(sha(bytes(N), pad(bytes(G))));
      const u = int(sha(pad(bytes(A)), pad(bytes(B))));
      const x = int(sha(salt, sha(Buffer.from(":"), p)));
      const K = sha(bytes(pow(B - k * pow(G, x), a + u * x)));
      const hN = sha(bytes(N));
      const hG = sha(pad(bytes(G)));
      const m1 = sha(hN.map((v, i) => v ^ hG[i]!), sha(Buffer.from(account)), salt, bytes(A), bytes(B), K);
      return { m1: m1.toString("base64"), m2: sha(bytes(A), m1, K).toString("base64") };
    },
  };
}
