import { $, $$, esc, go, sheet, toast } from '../app.js';
import { icon } from '../icons.js';
import { setSetting, settings } from '../settings.js';
import { hub } from '../hub.js';
import { signIn } from '../vault.js';
import { LIBS, STATES, errorText } from '../icloud.js';
import { folderOf, sourceName } from '../labels.js';

const ORDER = [['random', 'Au hasard'], ['memories', 'Souvenirs'], ['newest', 'Récentes'], ['oldest', 'Anciennes'], ['fixed', 'Image fixe']];
const ORDER_HELP = {
  random: 'Toutes les photos, mélangées à chaque tour.',
  memories: 'D’abord les photos prises à cette période les années passées, puis les autres.',
  newest: 'De la plus récente à la plus ancienne.',
  oldest: 'De la plus ancienne à la plus récente.',
  fixed: 'Une seule photo reste affichée.',
};
const SECONDS = [[10, '10 s'], [20, '20 s'], [60, '1 min'], [300, '5 min'], [900, '15 min'], [3600, '1 h']];
const LAYOUT = [['duo', 'Deux portraits'], ['single', 'Une à la fois'], ['full', 'Plein écran']];
const LAYOUT_HELP = {
  duo: 'Les photos verticales vont par deux, les horizontales prennent tout l’écran.',
  single: 'Une photo verticale s’affiche avec sa date à côté.',
  full: 'Chaque photo remplit l’écran, quitte à être recadrée.',
};
const INFO = [['all', 'Heure, météo et date'], ['time', 'Heure seule'], ['none', 'Rien']];

let albums = null, st = null, chosen = [], saveTimer = null, poll = null, root = null, failure = null;
const key = (s) => s.library + '/' + s.album;

const seg = (name, options) => '<div class="st-seg">' + options.map(([v, label]) =>
  '<button class="' + (settings[name] === v ? 'is-on' : '') + '" data-pset="' + name + '" data-v="' + v + '">' + label + '</button>').join('') + '</div>';

function accountHTML() {
  const s = STATES[st ? st.state : 'starting'] || STATES.error;
  const connected = st && !['login_required', 'code_required', 'locked'].includes(st.state);
  return '<span class="ps-dot' + (s.bad ? ' is-bad' : '') + '">' + icon(s.icon, 24) + '</span><div><b>' + (st && st.account ? esc(st.account) : 'iCloud') + '</b><span>' + s.text(st || {}) + '</span></div>' +
    (connected ? '<button class="icon-btn" data-sync aria-label="Synchroniser maintenant">' + icon('sync', 24) + '</button>' : '') +
    '<button class="btn' + (connected ? '' : ' btn--solid') + '" data-login>' + (connected ? 'Changer' : st && st.state === 'code_required' ? 'Saisir le code' : 'Se connecter') + '</button>';
}

function albumHTML(a) {
  const on = chosen.some((c) => key(c) === key(a));
  const src = st && st.sources.find((s) => key(s) === key(a));
  const readable = src && src.state !== 'unknown' && src.state !== 'missing';
  const note = a.missing ? 'Introuvable dans iCloud'
    : on && readable && src.hidden ? src.count + ' photos, ' + src.hidden + ' illisibles'
    : on && readable ? src.count + ' photo' + (src.count > 1 ? 's' : '')
    : a.count === 0 ? 'Vide' : a.count != null ? a.count + ' élément' + (a.count > 1 ? 's' : '') : '';
  return '<button class="ps-album' + (on ? ' is-on' : '') + '" role="checkbox" aria-checked="' + on + '" data-key="' + esc(key(a)) + '"><i>' + (on ? icon('check', 22) : '') + '</i><span><b>' + esc(sourceName(a)) + '</b><small>' + note + '</small></span></button>';
}

function albumsHTML() {
  // The account line above already says it.
  if (failure && st && failure.code === st.state) return '<p class="empty">Tes albums s’afficheront ici dès qu’il répondra.</p>';
  if (failure) return '<p class="empty">' + errorText(failure) + '</p>';
  if (!albums) return '<p class="empty">Lecture de tes albums…</p>';
  const favorites = albums.filter((a) => a.album === 'Favorites');
  const lost = chosen.filter((c) => !albums.some((a) => key(a) === key(c))).map((c) => ({ ...c, missing: true }));
  const groups = [['Choisis mais introuvables', lost], ['Favoris', favorites]];
  const add = (title, items) => groups.push([title, items.sort((x, y) => (y.count > 0) - (x.count > 0) || x.album.localeCompare(y.album, 'fr', { numeric: true }))]);
  const own = albums.filter((a) => a.album !== 'Favorites');
  ['SharedAlbums', 'SharedLibrary', 'PrimarySync'].forEach((lib) => add(LIBS[lib], own.filter((a) => a.library === lib && !folderOf(a))));
  [...new Set(own.map(folderOf).filter(Boolean))].forEach((f) => add(esc(f), own.filter((a) => folderOf(a) === f)));
  const partial = st && st.sources.some((s) => s.hidden);
  return (partial ? '<p class="ps-warn">' + icon('bell', 20) + '<span>iCloud ne donne pas les photos d’un album personnel quand elles sont dans la photothèque partagée. Un album partagé ou les favoris n’ont pas cette limite.</span></p>' : '') +
    groups.filter((g) => g[1].length).map(([title, items]) => '<div class="st-sub">' + title + '</div><div class="ps-list">' + items.map(albumHTML).join('') + '</div>').join('');
}

function paintAlbums() {
  const box = $('.ps-albums', root);
  if (!box) return;
  const top = box.scrollTop;
  box.innerHTML = albumsHTML();
  box.scrollTop = top;
  $$('[data-key]', box).forEach((b) => b.addEventListener('click', () => toggle(b.dataset.key)));
}
function paintAccount() {
  const box = $('.ps-account', root);
  if (!box) return;
  box.innerHTML = accountHTML();
  $('[data-login]', box).addEventListener('click', () => (st && st.state === 'code_required' ? askCode() : askLogin()));
  const s = $('[data-sync]', box);
  if (s) s.addEventListener('click', () => hub('/icloud/sync', {}).then(() => { toast('Synchronisation lancée', { icon: 'photo' }); setTimeout(refreshState, 600); }).catch((e) => toast(errorText(e), { error: true })));
}

function toggle(k) {
  const on = chosen.some((c) => key(c) === k);
  if (on && chosen.length === 1) { toast('Garde au moins un album', { icon: 'photo' }); return; }
  const a = albums.find((x) => key(x) === k);
  chosen = on ? chosen.filter((c) => key(c) !== k) : chosen.concat({ library: a.library, album: a.album });
  paintAlbums();
  // Several taps in a row are one choice: a single sync starts once the finger rests.
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, 1500);
}
async function save() {
  clearTimeout(saveTimer);
  saveTimer = null;
  try { st = await hub('/icloud/sources', { sources: chosen }); toast('Albums enregistrés', { icon: 'check' }); } catch (e) { toast(errorText(e), { error: true }); albums = null; load(); return; }
  if (root) { paintAccount(); paintAlbums(); }
}

async function refreshState() {
  if (!root) return;
  st = await hub('/icloud/state').catch((e) => ({ state: e.code, sources: [] }));
  if (!root) return;
  paintAccount();
  if (albums && !saveTimer) paintAlbums();
}
async function load() {
  await refreshState();
  if (!root) return;
  failure = null;
  try {
    const got = await hub('/icloud/albums');
    albums = got;
    if (!saveTimer) chosen = st.sources.map(({ library, album }) => ({ library, album }));
  } catch (e) { failure = e; }
  if (root) paintAlbums();
}

export function showPhotoSettings(el) {
  hidePhotoSettings();
  root = el;
  const fixed = settings.photoOrder === 'fixed';
  el.innerHTML = '<div class="ps"><section class="card ps-left"><div class="ps-account"></div><div class="ps-albums"></div></section>' +
    '<section class="card ps-right">' +
    '<div class="label">Ordre</div>' + seg('photoOrder', ORDER) + '<p class="st-note">' + ORDER_HELP[settings.photoOrder] + (fixed ? ' <button class="ps-link" data-choose>' + (settings.photoPinned ? 'Changer de photo' : 'Choisir la photo') + '</button>' : '') + '</p>' +
    '<div class="label">Durée de chaque page</div><div class="' + (fixed ? 'is-off' : '') + '">' + seg('photoSeconds', SECONDS) + '</div>' +
    '<div class="label">Mise en page</div>' + seg('photoLayout', LAYOUT) + '<p class="st-note">' + LAYOUT_HELP[settings.photoLayout] + '</p>' +
    '<div class="label">Par-dessus la photo</div>' + seg('photoInfo', INFO) +
    '<div class="label">Changement de page</div>' + seg('photoFade', [[true, 'Fondu'], [false, 'Direct']]) +
    '</section></div>';
  $$('[data-pset]', el).forEach((b) => b.addEventListener('click', () => {
    const raw = b.dataset.v, name = b.dataset.pset;
    setSetting(name, name === 'photoSeconds' ? +raw : name === 'photoFade' ? raw === 'true' : raw);
    showPhotoSettings(el);
    if (name === 'photoOrder' && raw === 'fixed' && !settings.photoPinned) { toast('Touche la photo à garder', { icon: 'photo' }); go('photos'); }
  }));
  const c = $('[data-choose]', el);
  if (c) c.addEventListener('click', () => go('photos'));
  paintAccount();
  paintAlbums();
  load();
  poll = setInterval(refreshState, 5000);
}
export function hidePhotoSettings() {
  clearInterval(poll);
  if (saveTimer) save();
  root = null;
}

// ------------------------------------------------------------ sign-in
function busy(box, on) { $$('button, input', box).forEach((b) => { b.disabled = on; }); }
function fail(box, e) { const p = $('.ps-error', box); if (p) p.textContent = errorText(e); }

function askLogin() {
  sheet('<h2 class="serif sheet-h">Connexion à iCloud</h2><form class="ps-form">' +
    '<label>Identifiant Apple<input type="email" name="account" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="' + (st && st.account ? esc(st.account) + ' (inchangé)' : 'prenom.nom@icloud.com') + '"></label>' +
    '<label>Mot de passe<input type="password" name="password" autocomplete="off"></label>' +
    '<p class="ps-error" role="alert"></p><p class="ps-safe">' + icon('lock', 20) + '<span>Chiffré avant de quitter le cadre, envoyé à Apple puis oublié. Il n’est enregistré nulle part.</span></p>' +
    '<div class="sheet-actions"><button type="button" class="btn" data-close>Annuler</button><button class="btn btn--solid">Continuer</button></div></form>', {
    cls: 'sheet--top',
    onMount: (box, close) => {
      const form = $('form', box);
      form.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const account = form.account.value.trim(), password = form.password.value;
        if (!password) { fail(box, { code: 'bad_password' }); return; }
        form.password.value = '';
        busy(box, true);
        try {
          st = await signIn(account, password);
          close();
          if (st.state === 'code_required') askCode(); else signedIn();
        } catch (e) { busy(box, false); fail(box, e.code ? e : { code: 'error' }); }
      });
    },
  });
}

function askCode() {
  let code = '', phone = null;
  sheet('<h2 class="serif sheet-h">Code de validation</h2><p class="ps-lead">Il s’affiche sur ton iPhone ou un autre appareil Apple.</p>' +
    '<div class="ps-code">' + '<i></i>'.repeat(6) + '</div><p class="ps-error" role="alert"></p>' +
    '<div class="ps-pad">' + [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => '<button data-n="' + n + '">' + n + '</button>').join('') +
    '<button class="ps-sms" data-sms>Recevoir un SMS</button><button data-n="0">0</button><button data-del aria-label="Effacer">' + icon('left', 28) + '</button></div>', {
    cls: 'sheet--code',
    onMount: (box, close) => {
      const draw = () => $$('.ps-code i', box).forEach((el, i) => { el.textContent = code[i] || ''; el.classList.toggle('is-next', i === code.length); });
      draw();
      $$('[data-n]', box).forEach((b) => b.addEventListener('click', async () => {
        if (code.length >= 6) return;
        $('.ps-error', box).textContent = '';
        code += b.dataset.n;
        draw();
        if (code.length < 6) return;
        busy(box, true);
        try { st = await hub('/icloud/code', { code, phone: phone === null ? undefined : phone }); close(); signedIn(); }
        catch (e) { busy(box, false); code = ''; draw(); fail(box, e); }
      }));
      $('[data-del]', box).addEventListener('click', () => { code = code.slice(0, -1); draw(); });
      $('[data-sms]', box).addEventListener('click', async () => {
        busy(box, true);
        try {
          const phones = await hub('/icloud/phones');
          if (!phones.length) throw { code: 'sms_refused' };
          await hub('/icloud/sms', { phone: phones[0].id });
          phone = phones[0].id;
          $('.ps-lead', box).textContent = 'SMS envoyé au ' + phones[0].number + '.';
        } catch (e) { fail(box, e); }
        busy(box, false);
      });
    },
  });
}
function signedIn() {
  toast('iCloud est connecté', { icon: 'check' });
  albums = null;
  if (root) load();
}
