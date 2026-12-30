import { HA_URL, token } from './ha.js';
import { STT } from './config.js';
import { LOCALE, tr } from './i18n.js';

// Native capture in the kiosk (window.WallframeKiosk) + Home Assistant speech-to-text.
const K = () => window.WallframeKiosk;

// Many frames have no wired microphone: speech stays off until the config names a service.
export const voiceAvailable = () => !!(STT && K() && K().startListening);

// Records until the speaker pauses (or 8 s), then returns the transcription.
export function listen(onLevel) {
  return new Promise((resolve, reject) => {
    if (!K().startListening()) { reject(new Error(tr('Mic unavailable', 'Micro indisponible'))); return; }
    const started = Date.now();
    let heard = false, quietSince = 0;
    const timer = setInterval(() => {
      const lvl = K().micLevel();
      if (onLevel) onLevel(lvl);
      const now = Date.now();
      if (lvl > 0.06) { heard = true; quietSince = 0; } else if (!quietSince) quietSince = now;
      const done = !K().isListening() || now - started > 8000 || (heard && quietSince && now - quietSince > 1200) || (!heard && now - started > 5000);
      if (!done) return;
      clearInterval(timer);
      const b64 = K().stopListening();
      if (!heard) { reject(new Error(tr('I didn’t hear anything', 'Je n’ai rien entendu'))); return; }
      transcribe(b64).then(resolve, reject);
    }, 100);
  });
}

export function stopListening() { if (voiceAvailable() && K().isListening()) K().stopListening(); }

async function transcribe(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const r = await fetch(HA_URL + '/api/stt/' + STT, {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + token(),
      'X-Speech-Content': 'format=wav; codec=pcm; sample_rate=16000; bit_rate=16; channel=1; language=' + LOCALE,
    },
    body: bytes,
  });
  const d = await r.json();
  if (!r.ok || d.result !== 'success' || !d.text) throw new Error(tr('Not understood, try again', 'Pas compris, réessaie'));
  return d.text.replace(/[.!?]+$/, '');
}
