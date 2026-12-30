// First start, and « change » in the settings: which Home Assistant, and the sign-in to it.
import { API_URL } from './ha.js';
import { $, $$, esc } from './app.js';
import { hub } from './hub.js';
import { LANG, tr } from './i18n.js';
import { icon } from './icons.js';
import { seal } from './seal.js';
import { bindLanguage, closeLayer, languageHTML, openLayer } from './pairing.js';

const ERRORS = {
  not_set: tr('Type the address of Home Assistant.', 'Tape l’adresse de Home Assistant.'),
  bad_address: tr('This address is not complete. Example: 192.168.1.10', 'Cette adresse est incomplète. Exemple : 192.168.1.10'),
  local_name: tr('The server cannot find this name. Type the IP address, such as 192.168.1.10.', 'Le serveur ne trouve pas ce nom. Tape l’adresse IP, par exemple 192.168.1.10.'),
  this_machine: tr('Type the address of this machine on your network, not localhost.', 'Tape l’adresse de cette machine sur ton réseau, pas localhost.'),
  unreachable: tr('Nothing answers at this address.', 'Rien ne répond à cette adresse.'),
  certificate: tr('The certificate of this address is refused. Try its http:// address.', 'Le certificat de cette adresse est refusé. Essaie son adresse en http://.'),
  not_home_assistant: tr('This is not Home Assistant.', 'Ce n’est pas Home Assistant.'),
  wrong_token: tr('Home Assistant refuses this token.', 'Home Assistant refuse ce jeton.'),
  sign_in_failed: tr('Home Assistant did not finish the sign-in. Try again.', 'Home Assistant n’a pas terminé la connexion. Recommence.'),
  sign_in_expired: tr('The sign-in took too long. Try again.', 'La connexion a pris trop de temps. Recommence.'),
  token_needed: tr('Type the token too.', 'Tape aussi le jeton.'),
  token_refused: tr('Proxmox refuses this token.', 'Proxmox refuse ce jeton.'),
  proxmox_unreachable: tr('Proxmox does not answer at this address.', 'Proxmox ne répond pas à cette adresse.'),
  bad_proxmox_token: tr('Expected: user@realm!name=xxxxxxxx-xxxx-…', 'Forme attendue : user@realm!nom=xxxxxxxx-xxxx-…'),
  key_refused: tr('Île-de-France Mobilités refuses this key.', 'Île-de-France Mobilités refuse cette clé.'),
  bad_secret: tr('This key has a space or a letter it cannot have.', 'Cette clé contient une espace ou une lettre impossible.'),
  bad_hosts: tr('One or more addresses, separated by commas.', 'Une ou plusieurs adresses, séparées par des virgules.'),
  bad_url: tr('Expected: http://192.168.1.30:8787', 'Forme attendue : http://192.168.1.30:8787'),
  bad_target: tr('Expected: 192.168.1.20:5000 or https://example.org', 'Forme attendue : 192.168.1.20:5000 ou https://example.org'),
  no_name: tr('Give each one a name.', 'Donne un nom à chacun.'),
  no_probe: tr('Add at least one.', 'Ajoutes-en au moins un.'),
  no_file: tr('This file is not in the data folder of the server.', 'Ce fichier n’est pas dans le dossier data du serveur.'),
  no_assistant: tr('The claude command is not on this server. Give the address of another one.', 'La commande claude n’est pas sur ce serveur. Indique l’adresse d’un autre.'),
  locked: tr('Set by hand on the server, in config.json or .env.', 'Réglé à la main sur le serveur, dans config.json ou .env.'),
  not_saved: tr('The server cannot write its settings.', 'Le serveur n’arrive pas à enregistrer ses réglages.'),
  service_unreachable: tr('The service does not answer. Try again in a moment.', 'Le service ne répond pas. Recommence dans un instant.'),
};
export const setupError = (e) => ERRORS[e.code || e] || (e.message && e.code ? e.message : tr('That did not work. Try again.', 'Ça n’a pas marché. Recommence.'));

/** The page is served over plain HTTP: a key never travels as it is. */
export const sealed = async (text) => seal((await hub('/setup/key')).key, text);

const shown = (url) => url.replace(/^http:\/\//, '');

/** What the return of the sign-in left in the address of the page: « done », the name of a problem, or ''. */
export function signInResult() {
  const found = /^#setup=(\w+)$/.exec(location.hash);
  if (found) history.replaceState(null, '', location.pathname);
  return found ? found[1] : '';
}

/** Resolves true once Home Assistant is connected, false when the person gives up. */
export function chooseHome({ current = '', error = '', cancel = false } = {}) {
  return new Promise((resolve) => {
    const el = openLayer('<div class="pair-text"><div class="label">' + icon('home', 18) + 'Home Assistant</div><h1 class="serif">' + tr('Connect your home', 'Connecte ta maison') + '</h1>' +
      '<p>' + tr('Sign in with your Home Assistant account. The password stays between you and Home Assistant.', 'Connecte-toi avec ton compte Home Assistant. Le mot de passe reste entre toi et Home Assistant.') + '</p>' +
      (cancel ? '' : '<p class="pair-server">' + tr('Also possible from a phone: open ', 'Possible aussi depuis un téléphone : ouvre ') + esc(shown(API_URL)) + tr(' with the same code.', ' avec le même code.') + '</p>') + '</div>' +
      '<form class="su-form"><div class="su-found"></div>' +
      '<label>' + tr('Address', 'Adresse') + '<input name="url" autocomplete="off" autocapitalize="none" spellcheck="false" inputmode="url" placeholder="192.168.1.10" value="' + esc(shown(current)) + '"></label>' +
      '<label class="su-token" hidden>' + tr('Long-lived access token', 'Jeton d’accès de longue durée') + '<input name="token" type="password" autocomplete="off"></label>' +
      '<p class="ps-error" role="alert">' + (error ? setupError(error) : '') + '</p>' +
      '<button class="btn btn--solid su-go">' + tr('Sign in', 'Se connecter') + '</button>' +
      '<div class="su-more"><button type="button" class="ps-link" data-token>' + tr('Use a token instead', 'Utiliser un jeton') + '</button>' +
      (cancel ? '<button type="button" class="ps-link" data-cancel>' + tr('Cancel', 'Annuler') + '</button>' : '') + '</div></form>' + (cancel ? '' : languageHTML()), 'pair--home');
    const form = $('form', el), found = $('.su-found', el), field = $('.su-token', el);
    // Another screen, or a phone, may finish it.
    const watch = cancel ? 0 : setInterval(() => hub('/config').then((c) => { if (!c.setup) end(true); }).catch(() => {}), 5000);
    const end = (done) => { clearInterval(watch); closeLayer(); resolve(done); };
    const fail = (e) => { $('.ps-error', el).textContent = setupError(e); };
    const busy = (on) => $$('button, input', form).forEach((b) => { b.disabled = on; });

    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const url = form.url.value.trim(), token = form.token.value.trim();
      fail({ code: '' });
      $('.ps-error', el).textContent = '';
      busy(true);
      try {
        if (field.hidden) { location.href = (await hub('/setup/home/sign-in', { url })).page; setTimeout(() => busy(false), 15000); return; }
        await hub('/setup/home/token', { url, sealed: await sealed(token) });
        end(true);
      } catch (e) { busy(false); fail(e); }
    });
    $('[data-token]', el).addEventListener('click', (ev) => {
      field.hidden = !field.hidden;
      ev.target.textContent = field.hidden ? tr('Use a token instead', 'Utiliser un jeton') : tr('Sign in with my account', 'Me connecter avec mon compte');
      $('.su-go', el).textContent = field.hidden ? tr('Sign in', 'Se connecter') : tr('Connect', 'Connecter');
    });
    if (cancel) $('[data-cancel]', el).addEventListener('click', () => end(false));
    else bindLanguage(el, (language) => hub('/setup/language', { language }));

    found.innerHTML = '<p class="su-look">' + tr('Looking for Home Assistant on your network…', 'Recherche de Home Assistant sur ton réseau…') + '</p>';
    hub('/setup/home/nearby?host=' + encodeURIComponent(new URL(API_URL).hostname)).catch(() => ({ found: [] })).then(({ found: list }) => {
      found.innerHTML = list.length ? list.map((u) => '<button type="button" class="su-ha" data-url="' + esc(shown(u)) + '">' + icon('home', 24) + '<span><b>Home Assistant</b><small>' + esc(shown(u)) + '</small></span></button>').join('')
        : '<p class="su-look">' + tr('Not found by itself. Type its address.', 'Pas trouvé tout seul. Tape son adresse.') + '</p>';
      const pick = (value) => { form.url.value = value; $$('.su-ha', found).forEach((b) => b.classList.toggle('is-on', b.dataset.url === value)); };
      $$('.su-ha', found).forEach((b) => b.addEventListener('click', () => pick(b.dataset.url)));
      if (list.length && !form.url.value) pick(shown(list[0]));
    });
    // The first screen decides the language of the house, until someone changes it.
    if (!cancel) hub('/setup/language', { language: LANG }).catch(() => {});
  });
}
