/** Contrôle de l'agent : pause, reprise, arrêt, niveau d'accès, progression, ouverture. */
import { Check, ChevronDown, FolderCheck, FolderPlus, Hand, Pause, Play, ShieldAlert, Square, Undo2, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useState } from 'react';
import type { AccessMode } from '../shared/types';
import { call } from './bridge';
import { attempt, get, isHeld, pause, resume, set, setAccess, show, stop, targets, useApp } from './store';
import { Button, Logo, Modal, Pop } from './ui';

const LEVEL = { ask: { name: 'Demander', I: Hand, d: 'L’agent demande votre accord avant chaque action sensible.' }, partial: { name: 'Partiel', I: FolderCheck, d: 'Libre dans les dossiers que vous choisissez. Il demande partout ailleurs.' }, full: { name: 'Total', I: ShieldAlert, d: 'Il agit sans demander, sauf pour ce qui est sans retour.' } } as const;
const MODES: AccessMode[] = ['ask', 'partial', 'full'];
const pickFolder = () => attempt(async () => { const d = await call('access.pickFolder'); if (d) await setAccess('partial', [...new Set([...get().access.folders, d])]); });

/** Choix du niveau, partagé par le menu du haut et les réglages. */
export function AccessChoice({ onDone }: { onDone?: () => void }) {
  const { access } = useApp();
  const pick = (m: AccessMode) => { if (m === access.mode) return; if (m === 'full') { onDone?.(); set({ askFull: true }); } else if (m === 'partial' && !access.folders.length) void pickFolder(); else void setAccess(m); };
  return <div className="levels" role="radiogroup" aria-label="Niveau d’accès">{MODES.map(m => { const { name, I, d } = LEVEL[m], on = access.mode === m; return <div key={m} className={`level m-${m} ${on ? 'on' : ''}`}><button type="button" role="radio" aria-checked={on} onClick={() => pick(m)}><I size={18} /><span><b>{name}</b><small>{d}</small></span>{on && <Check size={16} />}</button>
    {m === 'partial' && on && <div className="folders">{access.folders.map(f => <span key={f} className="chip" title={f}><span>{f}</span><button type="button" aria-label={`Retirer ${f}`} onClick={() => { const l = access.folders.filter(x => x !== f); void setAccess(l.length ? 'partial' : 'ask', l); }}><X size={14} /></button></span>)}<button type="button" className="link" onClick={() => void pickFolder()}><FolderPlus size={14} />Ajouter un dossier</button></div>}</div>; })}</div>;
}
/** Toujours visible en haut de la fenêtre. En accès élargi, un seul clic suffit pour revenir à « Demander ». */
export function AccessMenu() {
  const { access } = useApp(), { name, I } = LEVEL[access.mode];
  return <div className={`access m-${access.mode}`}><Pop align="right" className="acc" button={({ open, toggle }) => <button type="button" className="lvl" aria-expanded={open} onClick={toggle} title="Niveau d’accès de l’agent"><I size={16} /><span>{access.mode === 'full' ? 'Accès total' : name}</span><ChevronDown size={14} /></button>}>{close => <><h4>Niveau d’accès</h4><AccessChoice onDone={close} /><footer><small>Toujours confirmé : effacer définitivement, formater, publier, modifier une base.</small></footer></>}</Pop>
    {access.mode !== 'ask' && <button type="button" className="back" title="Revenir à « Demander »" aria-label="Revenir à « Demander »" onClick={() => void setAccess('ask')}><Undo2 size={14} /></button>}</div>;
}
export function FullDialog() {
  const close = () => set({ askFull: false });
  return <Modal title="Activer l’accès total ?" onClose={close} footer={<><span className="sp" /><Button kind="ghost" onClick={close}>Annuler</Button><Button kind="danger" onClick={() => { close(); void setAccess('full', undefined, true); }}>Activer l’accès total</Button></>}>
    <p>L’agent pourra modifier vos fichiers, installer des programmes et changer des réglages de Windows <b>sans vous demander</b>.</p>
    <ul className="warn"><li><b>Toujours confirmé :</b> formater, effacer définitivement, publier en ligne, modifier une base de données.</li><li><b>À savoir :</b> l’application repère ces actions en lisant les commandes et les scripts. Une commande très inhabituelle peut lui échapper. Gardez une sauvegarde de vos fichiers importants.</li><li><b>Pour revenir en arrière :</b> un clic sur la flèche, à côté de l’indicateur rouge en haut de la fenêtre.</li></ul></Modal>;
}

/** Pause, Continuer et Arrêter : toujours ensemble, dans les deux fenêtres, même si une autre discussion est ouverte. */
export function Controls() {
  const s = useApp(), ids = targets(s), held = isHeld(s); if (!ids.length) return null;
  const other = ids[0] !== s.sessionId, name = other ? (ids.length > 1 ? `les ${ids.length} tâches en cours` : `« ${s.sessions.find(x => x.id === ids[0])?.title ?? 'la tâche'} »`) : 'la tâche';
  return <span className="ctl" role="group" aria-label="Commandes de la tâche">{held ? <button type="button" className="hold on" onClick={() => void resume()} title={`Continuer ${name} (Ctrl+Maj+P)`}><Play size={14} fill="currentColor" /><span>Continuer</span></button> : <button type="button" className="hold" onClick={pause} title={`Mettre en pause ${name} (Ctrl+Maj+P)`}><Pause size={14} fill="currentColor" /><span>Pause</span></button>}
    <button type="button" className="stop" onClick={stop} title={`Arrêter ${name} (Ctrl+.)`}><Square size={14} fill="currentColor" /><span>Arrêter</span></button></span>;
}
/** Explique précisément l'état de la pause. */
export function PauseCard() {
  const { sessionId, pauses } = useApp(), p = sessionId ? pauses[sessionId] : undefined;
  return <AnimatePresence>{p && <motion.section key="pause" className={`paused ${p.state}`} role="status" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 6 }} transition={{ duration: 0.2 }}>
    <span className="mk">{p.state === 'pending' ? <i className="spin" /> : <Pause size={14} fill="currentColor" />}</span>{p.state === 'pending' ? <p><b>Pause demandée.</b> Une action déjà lancée se termine d’abord : <em>{p.doing}</em>. Ensuite, plus rien ne démarre.</p> : <p><b>En pause.</b> Rien ne démarre, tout le contexte est gardé. Ajoutez une remarque si vous voulez, puis continuez.</p>}</motion.section>}</AnimatePresence>;
}

const clockText = (ms: number) => { const s = Math.max(0, Math.floor(ms / 1000)); return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s`; };
function Clock({ id }: { id: string }) {
  const c = useApp(s => s.clocks[id]), [, tick] = useState(0); useEffect(() => { const t = setInterval(() => tick(n => n + 1), 1000); return () => clearInterval(t); }, []);
  return c ? <time>{clockText((c.since ?? Date.now()) - c.t0 - c.idle)}</time> : null;
}
/** Progression en direct : un segment par étape du plan. */
export function Progress() {
  const { sessionId, running, plan, pauses } = useApp(); if (!sessionId || running[sessionId] === undefined || !plan.length) return null;
  const done = plan.filter(p => p.status === 'done').length, now = plan.find(p => p.status === 'doing'), held = !!pauses[sessionId];
  return <button type="button" className={`strip ${held ? 'held' : ''}`} onClick={() => show('plan')} aria-label={`${done} étapes terminées sur ${plan.length}. Voir le plan`}><span className="now"><b>{done} sur {plan.length}</b><span key={now?.id}>{now?.title}</span><Clock id={sessionId} /></span><span className="segs">{plan.map(t => <i key={t.id} className={t.status} />)}</span></button>;
}

/** Écran d'ouverture : le trait de marge se trace, puis le nom. Bref, et n'importe quel geste le passe. */
const seen = (k: string) => { try { return localStorage.getItem(k) ?? ''; } catch { return ''; } };
export function useSplash(ready: boolean) {
  const [over, end] = useState(() => seen('calme') === 'oui' || matchMedia('(prefers-reduced-motion:reduce)').matches);
  useEffect(() => { if (over) return; const f = () => end(true), t = setTimeout(f, 1150); addEventListener('pointerdown', f); addEventListener('keydown', f); return () => { clearTimeout(t); removeEventListener('pointerdown', f); removeEventListener('keydown', f); }; }, [over]);
  return !ready || !over;
}
export const Splash = () => <div className="splash" role="status" aria-label="Ouverture"><div className="drag" /><i className="margin" /><div className="sign"><Logo src={seen('logo') || undefined} size={52} /><b>{(seen('nom') || 'Agent MKDD').replace(/^Agent Studio$/, 'Agent MKDD')}</b></div></div>;
