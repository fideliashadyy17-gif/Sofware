/** Restaurer une sauvegarde : on montre d'abord son contenu, puis on ajoute ce qui manque. */
import { Check } from 'lucide-react';
import { useState } from 'react';
import type { BackupInfo } from '../shared/types';
import { call } from './bridge';
import { attempt, get, newSession, openProject, refresh, set, toast, useApp } from './store';
import { Button, Modal, Toggle } from './ui';

export const restore = () => void attempt(async () => { const b = await call('data.inspect'); if (b) set({ backup: b }); });
export function RestoreDialog() {
  const b = useApp(s => s.backup) as BackupInfo, fresh = !get().settings.userName, [settings, setS] = useState(fresh), [busy, setB] = useState(false), n = b.newer, any = n.sessions + n.documents + n.questions > 0;
  const close = () => { if (busy) return; set({ backup: null }); void call('data.close').catch(() => {}); };
  const go = () => { setB(true); void attempt(async () => { const r = await call('data.restore', b.token, { settings }); await refresh(); set(s => ({ backup: null, settingsTab: null, docsTick: s.docsTick + 1, bankTick: s.bankTick + 1, filesTick: s.filesTick + 1 })); newSession(); const p = [...get().projects].sort((x, y) => y.openedAt - x.openedAt)[0]; if (p && !get().projects.some(x => x.id === get().projectId)) await openProject(p.id); const l = [r.sessions && `${r.sessions} discussion${r.sessions > 1 ? 's' : ''}`, r.documents && `${r.documents} document${r.documents > 1 ? 's' : ''}`, r.questions && `${r.questions} question${r.questions > 1 ? 's' : ''}`].filter(Boolean).join(', '); toast(l ? `Restauré : ${l}.` : 'Tout était déjà là.', 'ok', get().providers.some(x => x.hasKey) ? undefined : 'Ajoutez votre clé API dans Réglages › Modèles.'); }).finally(() => setB(false)); };
  const row = (label: string, all: number, add: number) => <div><dt>{label}</dt><dd><b>{all}</b><small>{!all ? '' : add ? `${add} à ajouter` : 'déjà là'}</small></dd></div>;
  return <Modal title="Restaurer une sauvegarde" onClose={close} footer={<><span className="sp" /><Button kind="ghost" disabled={busy} onClick={close}>Annuler</Button><Button kind="main" data-focus busy={busy} disabled={!any && !settings} onClick={go}>Restaurer</Button></>}>
    <p className="sub">{b.file}{b.date ? `, du ${new Date(b.date).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })}` : ''}</p><dl className="backup">{row('Discussions', b.sessions, n.sessions)}{row('Documents', b.documents, n.documents)}{row('Questions', b.questions, n.questions)}</dl>
    {b.settings && <Toggle on={settings} onChange={setS} label="Reprendre aussi le nom, l’apparence et les budgets" />}
    <ul className="points"><li><Check size={14} />Rien n’est effacé. Si un élément existe déjà, le plus récent est gardé.</li><li><Check size={14} />Une copie de vos données actuelles est faite avant.</li><li><Check size={14} />Clés, autorisations et comptes ne sont pas dans la sauvegarde.</li></ul></Modal>;
}
