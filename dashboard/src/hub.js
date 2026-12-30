import { API_URL, hubToken } from './ha.js';
import { tr } from './i18n.js';

const auth = () => ({ Authorization: 'Bearer ' + hubToken() });
let onRefusedCb = () => {};
/** Called when the server no longer knows the token of this frame. */
export function onRefused(fn) { onRefusedCb = fn; }

// Shown after an « … unreachable: » prefix.
const MESSAGES = {
  unreachable: tr('the server is not responding', 'le serveur ne répond pas'),
  unauthorized: tr('the server refused this frame', 'le serveur a refusé ce cadre'),
};
export class HubError extends Error {
  constructor(code, status) { super(MESSAGES[code] || code); this.code = code; this.status = status; }
}

/** opts: { base: another server than the one of the page, ms: time limit }. */
export async function hub(path, body, opts = {}) {
  let r;
  try {
    r = await fetch((opts.base || API_URL) + path, {
      ...(body === undefined ? { headers: auth() } : { method: 'POST', headers: { ...auth(), 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
      ...(opts.ms ? { signal: AbortSignal.timeout(opts.ms) } : {}),
    });
  } catch (e) { throw new HubError('unreachable', 0); }
  const data = await r.json().catch(() => null);
  if (!r.ok) {
    const code = (data && data.error) || 'error';
    // The iCloud sign-in answers 401 too, for a wrong password or code.
    if (r.status === 401 && !opts.base && (code === 'unauthorized' || code === 'error')) onRefusedCb();
    throw new HubError(code, r.status);
  }
  return data;
}

// Images need the bearer token, so they are fetched as blobs. The caller revokes the URL.
export async function photoUrl(name, size) {
  const r = await fetch(API_URL + '/photos/' + size + '/' + name, { headers: auth() });
  if (!r.ok) throw new HubError('photo', r.status);
  return URL.createObjectURL(await r.blob());
}
