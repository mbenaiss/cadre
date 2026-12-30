import { $, $$, esc, sheet, toast } from '../app.js';
import { hub } from '../hub.js';
import { LANG, keepLanguage, tr } from '../i18n.js';
import { icon } from '../icons.js';
import { chooseHome, sealed, setupError } from '../setup.js';

const reload = () => location.replace(location.pathname + '?t=' + Date.now());
const FEATURES = [
  { id: 'metro', icon: 'metro', title: tr('Next trains', 'Prochains métros'), about: tr('Paris region, with a free key', 'Île-de-France, avec une clé gratuite'), text: (v) => v.label || v.badge, edit: askMetro },
  { id: 'football', icon: 'ball', title: tr('Football team', 'Équipe de football'), about: tr('Results and next match', 'Résultats et prochain match'), text: (v) => v.name, edit: askFootball },
  { id: 'proxmox', icon: 'server', title: 'Proxmox', about: tr('Your servers, read only', 'Tes serveurs, en lecture seule'), text: (v) => v.hosts, edit: askProxmox },
  { id: 'homelab', icon: 'eye', title: tr('Machines and sites', 'Machines et sites'), about: tr('A card when one stops answering', 'Une carte quand l’un ne répond plus'), text: (v) => v.list.map((p) => p.label).join(', '), edit: askHomelab },
  { id: 'parcels', icon: 'box', title: tr('Parcels', 'Colis'), about: tr('From a parcel database', 'Depuis une base de colis'), text: (v) => v.url || v.db, edit: askParcels },
  { id: 'assistant', icon: 'sparkle', title: 'Assistant', about: tr('Answers and controls the home', 'Répond et pilote la maison'), text: (v) => v.url || (v.here ? tr('On this server', 'Sur ce serveur') : ''), edit: askAssistant },
];

const LOCK = '<span class="sv-lock">' + icon('lock', 20) + '</span>';
const sayLocked = () => toast(setupError('locked'), { icon: 'lock' });
let root = null, state = null, changed = false;

export async function showServices(el) {
  root = el;
  if (state) paint();
  else el.innerHTML = '<p class="empty">' + tr('Reading the settings…', 'Lecture des réglages…') + '</p>';
  try { state = await hub('/setup'); } catch (e) { if (root && !state) root.innerHTML = '<p class="empty">' + esc(setupError(e)) + '</p>'; return; }
  if (root) paint();
}
/** The other pages read the settings once, when the dashboard starts. */
export function hideServices() { root = null; if (changed) reload(); }

function paint() {
  const { home, features, languageLocked } = state;
  root.innerHTML = '<div class="sv"><section class="card sv-home"><span class="sv-ic">' + icon('home', 26) + '</span><div><b>Home Assistant</b><small>' + esc(home.url.replace(/^http:\/\//, '')) + '</small></div>' +
    (home.locked ? LOCK : '<button class="btn" data-home>' + tr('Change', 'Changer') + '</button>') + '</section>' +
    '<section class="card sv-lang"><b>' + tr('Language', 'Langue') + '</b><div class="st-seg">' + [['en', 'English'], ['fr', 'Français']].map(([id, name]) =>
      '<button class="' + (LANG === id ? 'is-on' : '') + '" data-lang="' + id + '">' + name + '</button>').join('') + '</div>' + (languageLocked ? LOCK : '') + '</section>' +
    FEATURES.map((f) => {
      const s = features[f.id], text = f.text(s.values);
      return '<section class="card sv-card' + (s.on ? ' is-on' : '') + '"><button class="sv-main" data-edit="' + f.id + '"><span class="sv-ic">' + icon(f.icon, 26) + '</span><span><b>' + f.title + '</b><small>' + (s.on && text ? esc(text) : f.about) + '</small></span></button>' +
        (s.locked ? LOCK : '<button class="sv-switch" role="switch" aria-checked="' + s.on + '" aria-label="' + f.title + '" data-switch="' + f.id + '"><i></i></button>') + '</section>';
    }).join('') + '</div>';
  $$('[data-lang]', root).forEach((b) => b.addEventListener('click', async () => {
    if (b.dataset.lang === LANG) return;
    if (languageLocked) { sayLocked(); return; }
    try { await hub('/setup/language', { language: b.dataset.lang }); if (keepLanguage(b.dataset.lang)) reload(); } catch (e) { toast(setupError(e), { error: true }); }
  }));
  const change = $('[data-home]', root);
  if (change) change.addEventListener('click', () => chooseHome({ current: home.url, cancel: true }).then((done) => { if (done) reload(); }));
  $$('[data-edit]', root).forEach((b) => b.addEventListener('click', () => open(b.dataset.edit)));
  $$('[data-switch]', root).forEach((b) => b.addEventListener('click', () => flip(b.dataset.switch)));
}

function open(id) {
  const f = FEATURES.find((x) => x.id === id), s = state.features[id];
  if (s.locked) sayLocked(); else f.edit(s.values);
}

async function flip(id) {
  const { on } = state.features[id];
  try { state = await hub('/setup/feature', { id, on: !on }); changed = true; if (root) paint(); } catch (e) {
    // Nothing typed yet: there is something to fill in first.
    if (!on && ['bad_value', 'no_assistant', 'token_needed'].includes(e.code)) open(id); else toast(setupError(e), { error: true });
  }
}

async function save(id, values, secret) {
  state = await hub('/setup/feature', { id, on: true, values, ...(secret ? { sealed: await sealed(secret) } : {}) });
  changed = true;
  if (root) paint();
  toast(tr('Saved', 'Enregistré'), { icon: 'check' });
}

// ------------------------------------------------------------ forms
const field = (name, label, attrs = '') => '<label>' + label + '<input name="' + name + '" autocomplete="off" autocapitalize="none" spellcheck="false" ' + attrs + '></label>';
const wide = (html) => html.replace('<label>', '<label class="is-wide">');
const hidden = (there) => 'type="password" placeholder="' + (there ? tr('Unchanged', 'Inchangé') : '') + '"';

/** One step of a form. `submit` returns true to close; a refusal is written under the fields. */
function step({ title, lead = '', fields, action = tr('Save', 'Enregistrer'), mount, submit }) {
  sheet('<h2 class="serif sheet-h">' + title + '</h2>' + (lead ? '<p class="ps-lead">' + lead + '</p>' : '') + '<form class="ps-form">' + fields + '<p class="ps-error" role="alert"></p>' +
    '<div class="sheet-actions"><button type="button" class="btn" data-close>' + tr('Cancel', 'Annuler') + '</button>' + (action ? '<button class="btn btn--solid">' + action + '</button>' : '') + '</div></form>', {
    cls: 'sheet--top',
    onMount: (box, close) => {
      const form = $('form', box);
      const run = async (work) => {
        const all = $$('button, input, textarea', box);
        $('.ps-error', box).textContent = '';
        all.forEach((b) => { b.disabled = true; });
        // Closed first: `submit` may open the next step in the same place.
        try { const next = await work(); close(); if (next) next(); } catch (e) { all.forEach((b) => { b.disabled = false; }); $('.ps-error', box).textContent = setupError(e); }
      };
      form.addEventListener('submit', (ev) => { ev.preventDefault(); if (submit) run(() => submit(form)); });
      if (mount) mount(box, run);
    },
  });
}

/** A list to choose from: [{ label, hint, then }]. */
function choose(title, items, lead) {
  step({ title, lead, action: '', fields: '<div class="sv-list">' + items.map((x, i) => '<button type="button" class="ps-album" data-i="' + i + '"><span><b>' + esc(x.label) + '</b><small>' + esc(x.hint || '') + '</small></span></button>').join('') + '</div>',
    mount: (box, run) => $$('[data-i]', box).forEach((b) => b.addEventListener('click', () => run(items[b.dataset.i].then))) });
}
const none = (text) => { throw { code: 'none', message: text }; };

function askMetro(values) {
  if (!values.key) {
    step({ title: tr('Next trains', 'Prochains métros'), lead: tr('The key is free: create an account on prim.iledefrance-mobilites.fr, then “Mes jetons d’authentification”.', 'La clé est gratuite : crée un compte sur prim.iledefrance-mobilites.fr, puis « Mes jetons d’authentification ».'),
      fields: wide(field('key', tr('Key', 'Clé'), 'type="password"')), action: tr('Continue', 'Continuer'),
      submit: async (f) => { state = await hub('/setup/metro/key', { sealed: await sealed(f.key.value) }); return () => askStop(values); } });
  } else askStop(values);
}
function askStop(values) {
  step({ title: tr('Which stop?', 'Quel arrêt ?'), action: tr('Search', 'Chercher'),
    fields: field('line', tr('Line', 'Ligne'), 'placeholder="1, 14, A, T3a" value="' + esc(values.badge) + '"') + field('stop', tr('Stop', 'Arrêt'), 'placeholder="Bastille"'),
    submit: async (f) => {
      const { stops } = await hub('/setup/metro/stops?' + new URLSearchParams({ line: f.line.value, stop: f.stop.value }));
      if (!stops.length) none(tr('No such stop on this line.', 'Aucun arrêt de ce nom sur cette ligne.'));
      return () => (stops.length === 1 ? askDirection(stops[0]) : choose(tr('Which stop?', 'Quel arrêt ?'), stops.slice(0, 8).map((s) => ({ label: s.name, hint: s.mode + ' ' + s.badge + ', ' + s.town, then: () => () => askDirection(s) }))));
    } });
}
async function askDirection(stop) {
  let directions;
  try { ({ directions } = await hub('/setup/metro/directions?' + new URLSearchParams({ line: stop.line, quays: stop.quays.join(',') }))); } catch (e) { toast(setupError(e), { error: true }); return; }
  const unknown = directions.every((d) => !d.to.length);
  choose(tr('Which direction?', 'Quelle direction ?'), directions.map((d) => ({
    label: d.to.length ? tr('Towards ', 'Vers ') + d.to.join(', ') : tr('Platform ', 'Quai ') + d.quay,
    then: () => save('metro', { line: stop.line, quay: d.quay, badge: stop.badge, mode: stop.mode, label: stop.name + (d.to.length ? ' → ' + d.to[0] : '') }),
  })), unknown ? tr('No train is announced now, so directions are unknown. Choose one, and come back during the day if it is the wrong one.', 'Aucun passage n’est annoncé maintenant, les directions sont donc inconnues. Choisis, et reviens en journée si ce n’est pas la bonne.') : '');
}

function askFootball(values) {
  step({ title: tr('Football team', 'Équipe de football'), action: tr('Search', 'Chercher'), fields: wide(field('name', tr('Name', 'Nom'), 'placeholder="Real Madrid" value="' + esc(values.name) + '"')),
    submit: async (f) => {
      const { teams } = await hub('/setup/football/teams?' + new URLSearchParams({ name: f.name.value }));
      if (!teams.length) none(tr('No team has this name.', 'Aucune équipe ne porte ce nom.'));
      return () => choose(tr('Which one?', 'Laquelle ?'), teams.map((t) => ({ label: t.name, hint: t.league, then: () => save('football', { teamId: t.id, name: t.name }) })));
    } });
}

function askProxmox(values) {
  step({ title: 'Proxmox', lead: tr('Datacenter › Permissions › API Tokens, with the role PVEAuditor on “/”: it reads everything and changes nothing.', 'Datacenter › Permissions › API Tokens, avec le rôle PVEAuditor sur « / » : il lit tout et ne change rien.'),
    fields: field('hosts', tr('Addresses', 'Adresses'), 'placeholder="192.168.1.20, 192.168.1.21" value="' + esc(values.hosts) + '"') + field('token', tr('Token', 'Jeton'), hidden(values.key)),
    submit: (f) => save('proxmox', { hosts: f.hosts.value }, f.token.value.trim()) });
}

function askHomelab(values) {
  const row = (p) => '<div class="sv-row"><input name="label" placeholder="NAS" aria-label="' + tr('Name', 'Nom') + '" value="' + esc(p.label) + '"><input name="target" placeholder="192.168.1.20:5000" aria-label="' + tr('Address', 'Adresse') + '" autocapitalize="none" spellcheck="false" value="' + esc(p.target) + '"><button type="button" class="icon-btn" data-del aria-label="' + tr('Remove', 'Retirer') + '">' + icon('x', 24) + '</button></div>';
  const empty = { label: '', target: '' };
  step({ title: tr('Machines and sites', 'Machines et sites'), lead: tr('An address with its port, or a web page.', 'Une adresse avec son port, ou une page web.'),
    fields: '<div class="sv-rows">' + (values.list.length ? values.list : [empty]).map(row).join('') + '</div><button type="button" class="ps-link" data-add>' + tr('Add another', 'En ajouter un') + '</button>',
    mount: (box) => {
      const rows = $('.sv-rows', box);
      rows.addEventListener('click', (ev) => { const b = ev.target.closest('[data-del]'); if (b) b.parentNode.remove(); });
      $('[data-add]', box).addEventListener('click', () => { rows.insertAdjacentHTML('beforeend', row(empty)); rows.scrollTop = rows.scrollHeight; $('input', rows.lastElementChild).focus(); });
    },
    submit: (f) => save('homelab', { list: $$('.sv-row', f).map((r) => ({ label: $('[name=label]', r).value, target: $('[name=target]', r).value })).filter((p) => p.label.trim() || p.target.trim()) }) });
}

function askParcels(values) {
  step({ title: tr('Parcels', 'Colis'), lead: tr('Another server that follows your parcels, or a SQLite file copied into the data folder.', 'Un autre serveur qui suit tes colis, ou un fichier SQLite copié dans le dossier data.'),
    fields: field('url', tr('Address of the server', 'Adresse du serveur'), 'placeholder="http://192.168.1.30:8787" value="' + esc(values.url) + '"') + field('db', tr('Or the file', 'Ou le fichier'), 'placeholder="parcels.db" value="' + esc(values.db) + '"'),
    submit: (f) => save('parcels', { url: f.url.value, db: f.db.value }) });
}

function askAssistant(values) {
  step({ title: 'Assistant', lead: tr('The claude command answers what you ask on the frame. It can read and control the home.', 'C’est la commande claude qui répond à tes questions. Elle peut lire et piloter la maison.'),
    fields: wide(field('url', values.here ? tr('Another server, or nothing for this one', 'Un autre serveur, ou rien pour celui-ci') : tr('Address of the server that has it', 'Adresse du serveur qui l’a'), 'placeholder="http://192.168.1.30:8787" value="' + esc(values.url) + '"')) +
      (values.here ? wide(field('prompt', tr('What it should know about the home', 'Ce qu’elle doit savoir de la maison'), 'value="' + esc(values.prompt) + '"')) : ''),
    submit: (f) => save('assistant', { url: f.url.value, prompt: f.prompt ? f.prompt.value : '' }) });
}
