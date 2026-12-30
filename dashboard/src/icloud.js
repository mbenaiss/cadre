// Wording of the iCloud connection, shared by the Photos tab and the settings.
import { esc } from './app.js';
import { sourceName } from './labels.js';

export const LIBS = { SharedLibrary: 'Photothèque partagée', SharedAlbums: 'Albums partagés', PrimarySync: 'Mes albums' };

function since(at) {
  const m = Math.round((Date.now() - new Date(at)) / 60000);
  return m < 1 ? 'à l’instant' : m < 60 ? 'il y a ' + m + ' min' : 'il y a ' + Math.round(m / 60) + ' h';
}
const space = (bytes) => (bytes >= 1e9 ? (bytes / 1e9).toFixed(1).replace('.', ',') + ' Go' : Math.max(1, Math.round(bytes / 1e6)) + ' Mo');
const missing = (st) => (st.sources || []).filter((s) => s.state === 'missing').map((s) => '«\u00a0' + esc(sourceName(s)) + '\u00a0»');

export const STATES = {
  starting: { icon: 'clock', text: () => 'Connexion à iCloud…' },
  syncing: { icon: 'clock', text: (st) => st.progress ? 'Téléchargement ' + st.progress.done + ' sur ' + st.progress.total : 'Lecture des albums…' },
  ok: {
    icon: 'check',
    text: (st) => {
      if (st.progress) return STATES.syncing.text(st);
      const gone = missing(st);
      return 'iCloud à jour' + (st.syncedAt ? ', ' + since(st.syncedAt) : '') + (st.bytes ? '. ' + space(st.bytes) + ' sur le serveur, originaux dans iCloud' : '') + (gone.length ? '. Introuvable : ' + gone.join(', ') : '');
    },
  },
  login_required: { icon: 'lock', bad: true, text: () => 'La connexion à iCloud a expiré ou n’est pas encore faite' },
  locked: { icon: 'lock', bad: true, text: () => 'Session chiffrée : elle s’ouvre seule depuis le cadre. Sinon, reconnecte le compte' },
  code_required: { icon: 'lock', bad: true, text: () => 'Apple attend le code de validation' },
  indexing: { icon: 'clock', text: () => 'Apple prépare la photothèque, le cadre réessaie tout seul' },
  no_album: { icon: 'photo', text: () => 'Choisis les albums à afficher dans Réglages, Photos et iCloud' },
  album_missing: { icon: 'bell', bad: true, text: () => 'Aucun des albums choisis n’existe dans iCloud' },
  offline: { icon: 'bell', bad: true, text: () => 'iCloud ne répond pas, le cadre réessaie tout seul' },
  unreachable: { icon: 'bell', bad: true, text: () => 'Le service de photos ne répond pas' },
  error: { icon: 'bell', bad: true, text: () => 'La dernière synchronisation a échoué, le cadre réessaie tout seul' },
};

export const ERRORS = {
  bad_account: 'Cette adresse n’est pas valide.',
  bad_password: 'Apple a refusé cet identifiant ou ce mot de passe.',
  too_many_attempts: 'Trop d’essais. Attends une heure pour ne pas bloquer ton compte Apple.',
  wrong_code: 'Ce code n’est pas le bon. Vérifie-le et recommence.',
  bad_code: 'Le code comporte six chiffres.',
  login_expired: 'La demande a expiré. Recommence la connexion.',
  no_login_pending: 'La demande a expiré. Recommence la connexion.',
  sms_refused: 'Apple n’a pas envoyé le SMS. Réessaie dans quelques minutes.',
  unsupported_2sa: 'Ce compte utilise l’ancienne validation en deux étapes. Active l’identification à deux facteurs sur l’iPhone.',
  offline: 'iCloud ne répond pas. Réessaie dans un instant.',
  unreachable: 'Le service de photos ne répond pas.',
  locked: 'La session iCloud est verrouillée. Reconnecte le compte.',
  login_required: 'Connecte d’abord le compte iCloud.',
};
export const errorText = (e) => ERRORS[e.code] || 'L’opération a échoué. Réessaie.';
