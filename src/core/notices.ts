import type { Events } from '../shared/types';
import type { Studio } from './studio';

/** Prévient l'utilisateur quand il fait autre chose : travail terminé, accord ou réponse attendus. */
export function notices(s: Studio) {
  const open = new Map<string, () => void>(), off = (id: string) => { open.get(id)?.(); open.delete(id); };
  const title = async (id: string) => (await s.store.session(id).catch(() => undefined))?.title ?? 'Votre discussion';
  const tell = (key: string, session: string, n: { title: string; body: string }) => { off(key); const close = s.host.notify?.(n, () => { s.host.focusMain?.(); s.emit('command', { name: 'open', session }); }); if (close) open.set(key, close); };
  return s.onAny((k, d) => {
    const on = { done: true, ask: true, ...s.store.config.settings.notify };
    if (k === 'permissionDone' || k === 'questionDone') return off(d.id);
    if (k === 'run') { const r = d as Events['run']; if (r.running) return off('fin:' + r.sessionId); if (!r.end || r.end === 'stopped' || !on.done || s.host.watching?.()) return; return void title(r.sessionId).then(t => tell('fin:' + r.sessionId, r.sessionId, { title: r.end === 'ok' ? 'Travail terminé' : 'L’agent s’est arrêté avant la fin', body: t })); }
    if (!on.ask || s.host.watching?.()) return;
    // Le détail d'une action n'est jamais recopié : une notification peut s'afficher sur un écran partagé.
    if (k === 'permission') void title(d.sessionId).then(t => { if (s.permissions.list().some(p => p.id === d.id)) tell(d.id, d.sessionId, { title: 'L’agent attend votre accord', body: `${d.title}. ${t}` }); });
    if (k === 'question') tell(d.id, d.sessionId, { title: 'L’agent vous pose une question', body: d.question });
  });
}
