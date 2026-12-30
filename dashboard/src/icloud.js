// Wording of the iCloud connection, shared by the Photos tab and the settings.
import { esc } from './app.js';
import { decimal, tr } from './i18n.js';
import { sourceName } from './labels.js';

export const LIBS = {
  SharedLibrary: tr('Shared Library', 'Photothèque partagée'),
  SharedAlbums: tr('Shared albums', 'Albums partagés'),
  PrimarySync: tr('My albums', 'Mes albums'),
};

function since(at) {
  const m = Math.round((Date.now() - new Date(at)) / 60000);
  if (m < 1) return tr('just now', 'à l’instant');
  return m < 60 ? tr(m + ' min ago', 'il y a ' + m + ' min') : tr(Math.round(m / 60) + ' h ago', 'il y a ' + Math.round(m / 60) + ' h');
}
const space = (bytes) => (bytes >= 1e9 ? decimal((bytes / 1e9).toFixed(1)) + tr(' GB', ' Go') : Math.max(1, Math.round(bytes / 1e6)) + tr(' MB', ' Mo'));
const missing = (st) => (st.sources || []).filter((s) => s.state === 'missing').map((s) => tr('“' + esc(sourceName(s)) + '”', '«\u00a0' + esc(sourceName(s)) + '\u00a0»'));

export const STATES = {
  starting: { icon: 'clock', text: () => tr('Connecting to iCloud…', 'Connexion à iCloud…') },
  syncing: { icon: 'clock', text: (st) => st.progress ? tr('Downloading ' + st.progress.done + ' of ' + st.progress.total, 'Téléchargement ' + st.progress.done + ' sur ' + st.progress.total) : tr('Reading albums…', 'Lecture des albums…') },
  ok: {
    icon: 'check',
    text: (st) => {
      if (st.progress) return STATES.syncing.text(st);
      const gone = missing(st);
      return tr('iCloud in sync', 'iCloud à jour') + (st.syncedAt ? ', ' + since(st.syncedAt) : '') +
        (st.bytes ? '. ' + space(st.bytes) + tr(' on the server, originals in iCloud', ' sur le serveur, originaux dans iCloud') : '') +
        (gone.length ? tr('. Not found: ', '. Introuvable : ') + gone.join(', ') : '');
    },
  },
  login_required: { icon: 'lock', bad: true, text: () => tr('The iCloud sign-in has expired or is not done yet', 'La connexion à iCloud a expiré ou n’est pas encore faite') },
  locked: { icon: 'lock', bad: true, text: () => tr('Encrypted session: the frame unlocks it by itself. If not, sign in again', 'Session chiffrée : elle s’ouvre seule depuis le cadre. Sinon, reconnecte le compte') },
  code_required: { icon: 'lock', bad: true, text: () => tr('Apple is waiting for the code', 'Apple attend le code de validation') },
  indexing: { icon: 'clock', text: () => tr('Apple is preparing the library, the frame will retry', 'Apple prépare la photothèque, le cadre réessaie tout seul') },
  no_album: { icon: 'photo', text: () => tr('Choose albums to show in Settings, Photos and iCloud', 'Choisis les albums à afficher dans Réglages, Photos et iCloud') },
  album_missing: { icon: 'bell', bad: true, text: () => tr('None of the chosen albums exists in iCloud', 'Aucun des albums choisis n’existe dans iCloud') },
  offline: { icon: 'bell', bad: true, text: () => tr('iCloud is not responding, the frame will retry', 'iCloud ne répond pas, le cadre réessaie tout seul') },
  unreachable: { icon: 'bell', bad: true, text: () => tr('The photo service is not responding', 'Le service de photos ne répond pas') },
  error: { icon: 'bell', bad: true, text: () => tr('The last sync failed, the frame will retry', 'La dernière synchronisation a échoué, le cadre réessaie tout seul') },
};

export const ERRORS = {
  bad_account: tr('This address is not valid.', 'Cette adresse n’est pas valide.'),
  bad_password: tr('Apple refused this account or password.', 'Apple a refusé cet identifiant ou ce mot de passe.'),
  too_many_attempts: tr('Too many tries. Wait an hour to avoid locking your Apple Account.', 'Trop d’essais. Attends une heure pour ne pas bloquer ton compte Apple.'),
  wrong_code: tr('That is not the right code. Check it and try again.', 'Ce code n’est pas le bon. Vérifie-le et recommence.'),
  bad_code: tr('The code has six digits.', 'Le code comporte six chiffres.'),
  login_expired: tr('The request has expired. Sign in again.', 'La demande a expiré. Recommence la connexion.'),
  no_login_pending: tr('The request has expired. Sign in again.', 'La demande a expiré. Recommence la connexion.'),
  sms_refused: tr('Apple did not send the SMS. Try again in a few minutes.', 'Apple n’a pas envoyé le SMS. Réessaie dans quelques minutes.'),
  unsupported_2sa: tr('This account uses the old two-step verification. Turn on two-factor authentication on the iPhone.', 'Ce compte utilise l’ancienne validation en deux étapes. Active l’identification à deux facteurs sur l’iPhone.'),
  offline: tr('iCloud is not responding. Try again in a moment.', 'iCloud ne répond pas. Réessaie dans un instant.'),
  unreachable: tr('The photo service is not responding.', 'Le service de photos ne répond pas.'),
  locked: tr('The iCloud session is locked. Sign in again.', 'La session iCloud est verrouillée. Reconnecte le compte.'),
  login_required: tr('Sign in to the iCloud account first.', 'Connecte d’abord le compte iCloud.'),
};
export const errorText = (e) => ERRORS[e.code] || tr('That did not work. Try again.', 'L’opération a échoué. Réessaie.');
