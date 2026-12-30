// The iCloud session is stored encrypted on the server, with a key that only this frame keeps: after
// a restart of the server the frame gives it back, and a copy of the server disk alone is useless.
import { hub } from './hub.js';

const KEY = 'wallframe.icloudKey';
let refused = false;

async function send(path, text, body) {
  const [{ seal }, { key }] = await Promise.all([import('./seal.js'), hub('/icloud/key')]);
  return hub(path, { ...body, sealed: seal(key, text) });
}
async function storageKey() {
  let key = localStorage.getItem(KEY);
  if (!key) { key = (await import('./seal.js')).newKey(); localStorage.setItem(KEY, key); }
  return key;
}

export async function signIn(account, password) {
  const key = await storageKey();
  const st = await send('/icloud/login', JSON.stringify({ password, key }), { account });
  refused = false;
  return st;
}

/** Hands the key over when the server needs it. Only the frame does it, not a visiting browser. */
export async function keepUnlocked() {
  if (!window.WallframeKiosk || refused) return;
  try {
    const st = await hub('/icloud/state');
    const has = !!localStorage.getItem(KEY);
    if (st.state === 'locked' ? has : st.account && !st.sealed) await send('/icloud/unlock', await storageKey());
  } catch (e) {
    // Another device signed in since: its key is the right one now, asking again is pointless.
    if (e.code === 'wrong_key') refused = true;
  }
}
