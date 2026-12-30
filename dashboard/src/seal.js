// The dashboard is served over plain HTTP, where crypto.subtle does not exist: what the frame tells
// the icloud module (Apple password, storage key) is sealed here and opened by its Sealer.
import { x25519 } from '@noble/curves/ed25519.js';
import { gcm } from '@noble/ciphers/aes.js';
import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';

const INFO = new TextEncoder().encode('wallframe-icloud-login-v1');
const b64 = (bytes) => btoa(String.fromCharCode(...bytes));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export const newKey = () => b64(crypto.getRandomValues(new Uint8Array(32)));

export function seal(serverKey, text) {
  const server = unb64(serverKey);
  const { secretKey, publicKey } = x25519.keygen();
  const salt = new Uint8Array(64);
  salt.set(publicKey);
  salt.set(server, 32);
  const key = hkdf(sha256, x25519.getSharedSecret(secretKey, server), salt, INFO, 32);
  // A zero nonce is safe: the derived key encrypts this single message.
  return { key: b64(publicKey), box: b64(gcm(key, new Uint8Array(12)).encrypt(new TextEncoder().encode(text))) };
}
