// Full-screen layer shown before the dashboard: the code that gives this screen its token, or the wait for the server.
import { API_URL, setHubToken } from './ha.js';
import { $, $$ } from './app.js';
import { LANG, keepLanguage, tr } from './i18n.js';
import { icon } from './icons.js';

const LENGTH = 6;
const ERRORS = {
  wrong_code: tr('This is not the right code. Check it and try again.', 'Ce code n’est pas le bon. Vérifie-le et recommence.'),
  too_many_attempts: tr('Too many tries. Run “wallframe pair” on the server for a new code.', 'Trop d’essais. Lance « wallframe pair » sur le serveur pour obtenir un nouveau code.'),
  expired: tr('This code has expired. Run “wallframe pair” on the server for a new one.', 'Ce code a expiré. Lance « wallframe pair » sur le serveur pour en obtenir un nouveau.'),
  unreachable: tr('The server does not answer. Check that it is running, then try again.', 'Le serveur ne répond pas. Vérifie qu’il est démarré, puis recommence.'),
};
export const pairingError = (code) => ERRORS[code] || tr('Pairing failed. Try again in a moment.', 'L’association a échoué. Recommence dans un instant.');

async function askToken(code) {
  let r;
  try {
    r = await fetch(API_URL + '/pair', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code }), signal: AbortSignal.timeout(10000) });
  } catch (e) { throw new Error('unreachable'); }
  const data = await r.json().catch(() => null);
  if (!r.ok || !data || !data.token) throw new Error((data && data.error) || 'error');
  return data.token;
}

export function openLayer(html, cls = '') {
  const el = $('#pair');
  el.innerHTML = html;
  el.className = 'pair is-open ' + cls;
  // The page is alive: index.html must not reload it while someone types the code.
  window.WallframeReady = true;
  return el;
}
export function closeLayer() { const el = $('#pair'); el.classList.remove('is-open'); el.innerHTML = ''; }

const LANGUAGES = [['en', 'English'], ['fr', 'Français']];
export const languageHTML = () => '<div class="pair-lang">' + LANGUAGES.map(([id, name]) => '<button type="button" data-lang="' + id + '" class="' + (id === LANG ? 'is-on' : '') + '">' + name + '</button>').join('') + '</div>';
/** `before` tells the server, once this screen may talk to it. */
export function bindLanguage(el, before = async () => {}) {
  $$('[data-lang]', el).forEach((b) => b.addEventListener('click', async () => {
    await before(b.dataset.lang).catch(() => {});
    if (keepLanguage(b.dataset.lang)) location.reload();
  }));
}

export function showWaiting(text) {
  openLayer('<div class="pair-wait"><div class="label">Wallframe</div><h1 class="serif">' + text + '</h1><p>' + API_URL.replace(/^https?:\/\//, '') + '</p></div>');
}

let asking = null;
/** Resolves once the server has given a token. */
export function pair() {
  return (asking = asking || new Promise((resolve) => {
    const el = openLayer('<div class="pair-text"><div class="label">' + icon('lock', 18) + tr('First connection', 'Première connexion') + '</div><h1 class="serif">' + tr('Pair the frame', 'Associer le cadre') + '</h1>' +
      '<p>' + tr('Type the six digits shown at the end of the installation. For a new code, run “wallframe pair” on the server.', 'Tape les six chiffres affichés à la fin de l’installation. Pour un nouveau code, lance « wallframe pair » sur le serveur.') + '</p>' +
      '<div class="ps-code">' + '<i></i>'.repeat(LENGTH) + '</div><p class="ps-error" role="alert"></p>' +
      '<p class="pair-server">' + tr('Server: ', 'Serveur : ') + API_URL.replace(/^https?:\/\//, '') + '</p></div>' +
      '<div class="ps-pad">' + [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => '<button data-n="' + n + '">' + n + '</button>').join('') +
      '<button class="ps-sms" data-clear>' + tr('Clear', 'Effacer') + '</button><button data-n="0">0</button><button data-del aria-label="' + tr('Delete the last digit', 'Supprimer le dernier chiffre') + '">' + icon('left', 34) + '</button></div>' + languageHTML());
    bindLanguage(el);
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
