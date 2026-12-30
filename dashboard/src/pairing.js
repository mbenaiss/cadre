// Full-screen layer shown before the dashboard: the code that gives this screen its token, or the wait for the server.
import { API_URL, setHubToken } from './ha.js';
import { $, $$ } from './app.js';
import { icon } from './icons.js';

const LENGTH = 6;
const ERRORS = {
  wrong_code: 'Ce code n’est pas le bon. Vérifie-le et recommence.',
  too_many_attempts: 'Trop d’essais. Lance « cadre pair » sur le serveur pour obtenir un nouveau code.',
  expired: 'Ce code a expiré. Lance « cadre pair » sur le serveur pour en obtenir un nouveau.',
  unreachable: 'Le serveur ne répond pas. Vérifie qu’il est démarré, puis recommence.',
};
export const pairingError = (code) => ERRORS[code] || 'L’association a échoué. Recommence dans un instant.';

async function askToken(code) {
  let r;
  try {
    r = await fetch(API_URL + '/pair', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code }), signal: AbortSignal.timeout(10000) });
  } catch (e) { throw new Error('unreachable'); }
  const data = await r.json().catch(() => null);
  if (!r.ok || !data || !data.token) throw new Error((data && data.error) || 'error');
  return data.token;
}

function open(html) {
  const el = $('#pair');
  el.innerHTML = html;
  el.classList.add('is-open');
  // The page is alive: index.html must not reload it while someone types the code.
  window.CadreReady = true;
  return el;
}
export function closeLayer() { const el = $('#pair'); el.classList.remove('is-open'); el.innerHTML = ''; }

export function showWaiting(text) {
  open('<div class="pair-wait"><div class="label">Cadre</div><h1 class="serif">' + text + '</h1><p>' + API_URL.replace(/^https?:\/\//, '') + '</p></div>');
}

let asking = null;
/** Resolves once the server has given a token. */
export function pair() {
  return (asking = asking || new Promise((resolve) => {
    const el = open('<div class="pair-text"><div class="label">' + icon('lock', 18) + 'Première connexion</div><h1 class="serif">Associer le cadre</h1>' +
      '<p>Tape le code à six chiffres que donne la commande « cadre pair ». Le serveur l’écrit aussi dans son journal au démarrage. Il reste valable 15 minutes.</p>' +
      '<div class="ps-code">' + '<i></i>'.repeat(LENGTH) + '</div><p class="ps-error" role="alert"></p>' +
      '<p class="pair-server">Serveur : ' + API_URL.replace(/^https?:\/\//, '') + '</p></div>' +
      '<div class="ps-pad">' + [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => '<button data-n="' + n + '">' + n + '</button>').join('') +
      '<button class="ps-sms" data-clear>Effacer</button><button data-n="0">0</button><button data-del aria-label="Supprimer le dernier chiffre">' + icon('left', 34) + '</button></div>');
    let code = '', busy = false;
    const draw = () => $$('.ps-code i', el).forEach((box, i) => { box.textContent = code[i] || ''; box.classList.toggle('is-next', i === code.length); });
    const error = (text) => { $('.ps-error', el).textContent = text; };
    const type = async (digit) => {
      if (busy || code.length >= LENGTH) return;
      error('');
      code += digit;
      draw();
      if (code.length < LENGTH) return;
      busy = true;
      $$('button', el).forEach((b) => { b.disabled = true; });
      try {
        setHubToken(await askToken(code));
        document.removeEventListener('keydown', onKey);
        asking = null;
        resolve();
      } catch (e) {
        code = '';
        draw();
        error(pairingError(e.message));
        $$('button', el).forEach((b) => { b.disabled = false; });
      }
      busy = false;
    };
    const erase = (all) => { if (!busy) { code = all ? '' : code.slice(0, -1); draw(); } };
    const onKey = (e) => { if (/^\d$/.test(e.key)) type(e.key); else if (e.key === 'Backspace') erase(false); };
    draw();
    $$('[data-n]', el).forEach((b) => b.addEventListener('click', () => type(b.dataset.n)));
    $('[data-del]', el).addEventListener('click', () => erase(false));
    $('[data-clear]', el).addEventListener('click', () => erase(true));
    document.addEventListener('keydown', onKey);
  }));
}
