import { app } from 'electron';
import updater from 'electron-updater';
import { StudioError } from '../core/util';
import type { UpdateState } from '../shared/types';
interface Hooks { emit: (s: UpdateState) => void; busy: () => boolean; /** Enregistre tout avant de lancer l'installateur. */ before: () => Promise<void>; /** L'installation n'a pas démarré : l'application reste ouverte. */ failed: () => void }
/** Mises à jour depuis les publications GitHub. Les données de l'utilisateur sont ailleurs : elles ne sont pas touchées. */
export function updates({ emit, busy, before, failed }: Hooks) {
  let state: UpdateState = { status: app.isPackaged ? 'idle' : 'unsupported' }, retry: NodeJS.Timeout | undefined, installing = false; const go = (s: UpdateState) => { state = s; emit(s); }, u = updater.autoUpdater; u.autoDownload = true; u.autoInstallOnAppQuit = true; u.logger = null;
  u.on('checking-for-update', () => go({ status: 'checking' })); u.on('update-not-available', () => go({ status: 'none' })); u.on('update-available', i => go({ status: 'available', version: i.version })); u.on('download-progress', p => go({ status: 'downloading', version: state.version, percent: p.percent })); u.on('update-downloaded', i => go({ status: 'ready', version: i.version }));
  u.on('error', e => {
    if (installing) { installing = false; failed(); }
    go({ status: 'error', error: /sha512|checksum/i.test(e.message) ? 'Le fichier téléchargé est abîmé. Il n’a pas été installé.' : /404|no published|latest\.yml/i.test(e.message) ? 'Aucune mise à jour n’est publiée pour le moment.' : /net::|ENOTFOUND|ECONN|ETIMEDOUT/i.test(e.message) ? 'Connexion impossible. Vérifiez votre accès à Internet.'  : 'La mise à jour n’a pas pu être téléchargée.' });
    clearTimeout(retry); retry = setTimeout(() => void check(), 15 * 60_000);
  });
  const check = async () => { if (app.isPackaged && !['checking', 'downloading', 'available', 'ready'].includes(state.status)) await u.checkForUpdates().catch(() => {}); return state; };
  if (app.isPackaged) { setTimeout(() => void check(), 4000); setInterval(() => void check(), 6 * 3600_000); }
  return {
    'update.state': async () => state, 'update.check': check,
    'update.install': async () => {
      if (state.status !== 'ready' || installing) return; if (busy()) throw new StudioError('busy', 'Une tâche est en cours.', 'Attendez la fin ou arrêtez-la, puis redémarrez.');
      installing = true; await before(); u.quitAndInstall(true, true);
    },
  };
}
