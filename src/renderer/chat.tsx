import { AppWindow, ArrowUp, BookOpen, ChevronRight, Database, FileText, FolderSearch, Globe, GraduationCap, Hand, Image as Img, Info, Mic, Paperclip, Pencil, Plug, Server, ShieldAlert, ShieldCheck, Terminal, Trash2, TriangleAlert, Undo2, Upload, Play, Wrench, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { memo, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { Attachment, Item, PermissionRequest, Question } from '../shared/types';
import { call } from './bridge';
import { PauseCard, Progress } from './control';
import { Markdown } from './markdown';
import { attempt, fail, get, openSession, project, saveSettings, send, set, show, toast, useApp } from './store';
import { Button, count, Icon, Logo, money, toBase64 } from './ui';
import { toggleVoice } from './voice';

const ICON: [RegExp, typeof Terminal][] = [[/^(run_command)/, Terminal], [/^(start_server|server_)/, Server], [/^(write|edit|move)_file/, Pencil], [/delete/, Trash2], [/^(list|search)_files/, FolderSearch], [/read_file/, FileText], [/^document/, FileText], [/web/, Globe], [/open_app/, AppWindow], [/preview/, Img], [/supabase/, Database], [/github_push|vercel_deploy/, Upload]];
const iconOf = (n: string) => ICON.find(([r]) => r.test(n))?.[1] ?? Plug;

const Tool = memo(({ i }: { i: Extract<Item, { type: 'tool' }> }) => {
  const I = iconOf(i.name), more = !!(i.detail || i.output || i.image);
  return <details className={`step ${i.status} ${i.role}`}><summary aria-disabled={!more}><span className="dot"><I size={14} /></span><span className="t">{i.title}</span>{i.status === 'running' ? <i className="spin" aria-label="En cours" /> : i.status === 'error' ? <em>Échec</em> : i.status === 'denied' ? <em>Refusé</em> : i.status === 'skipped' ? <small>Non exécuté</small> : i.ms && i.ms > 2000 ? <small>{Math.round(i.ms / 1000)} s</small> : null}{more && <ChevronRight className="chev" size={14} />}</summary>
    {more && <div className="out">{i.detail && <pre className="cmd">{i.detail}</pre>}{i.image && <img src={i.image} alt="Capture de l’aperçu contrôlé par l’agent" />}{i.output && <pre>{i.output}</pre>}</div>}</details>;
});
const Row = memo(({ i, last, running }: { i: Item; last: boolean; running: boolean }) => {
  switch (i.type) {
    case 'user': return <div className="me">{!!i.attachments?.length && <div className="atts">{i.attachments.map((a, k) => a.kind === 'image' ? <img key={k} src={`data:${a.mime};base64,${a.data}`} alt={a.name} /> : <span key={k} className="chip"><FileText size={13} />{a.name}</span>)}</div>}{i.text && <p>{i.text}</p>}</div>;
    case 'assistant': return i.text.trim() ? <div className={`says ${i.role} ${i.streaming ? 'live' : ''}`}>{i.role === 'review' && <b className="who">Vérificateur</b>}<Markdown text={i.text} /></div> : null;
    case 'tool': return <Tool i={i} />;
    case 'notice': return <div className={`note ${i.level}`}><span className="dot">{i.level === 'info' ? <Info size={14} /> : <TriangleAlert size={14} />}</span><div><p>{i.text}</p>{i.hint && <small>{i.hint}</small>}
      {last && !running && ['steps', 'budget', 'network', 'rate_limit', 'server', 'aborted', 'empty', 'timeout'].includes(i.code ?? '') && <Button small onClick={() => void send('Continue là où tu t’es arrêté.', [])}>Continuer</Button>}
      {['no_key', 'key_refused', 'no_credit', 'forbidden', 'model', 'too_long'].includes(i.code ?? '') && <Button small onClick={() => set({ settingsTab: 'models' })}>Ouvrir les modèles</Button>}{i.code === 'budget' && <Button small onClick={() => set({ settingsTab: 'budget' })}>Modifier le budget</Button>}
      {i.url && <Button small onClick={() => void attempt(() => call('preview.external', i.url!))}>Ouvrir la page</Button>}</div></div>;
    case 'review': return <div className={`verdict ${i.approved ? 'yes' : 'no'}`}><span className="dot">{i.approved ? <ShieldCheck size={15} /> : <ShieldAlert size={15} />}</span><div><b>{i.approved ? 'Travail vérifié' : 'Corrections demandées'}</b><Markdown text={i.text} />{!!i.problems.length && <ul>{i.problems.map((p, k) => <li key={k}>{p}</li>)}</ul>}</div></div>;
    case 'document': return <button className="doc" type="button" onClick={() => show('docs', { docId: i.docId })}><span className="sheet"><FileText size={20} /></span><span><b>{i.title}</b><small>Version {i.version}, PDF et Word</small></span><ChevronRight size={16} /></button>;
    case 'summary': return <Summary i={i} />;
  }
});
function Summary({ i }: { i: Extract<Item, { type: 'summary' }> }) {
  const s = Math.round(i.ms / 1000), t = i.usage.input + i.usage.output;
  return <div className="sum"><span>{s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`}</span>{t > 0 && <span>{count(t)} jetons</span>}{t > 0 && <span>{i.usage.unpriced ? (i.usage.cost ? `${money(i.usage.cost)} + part inconnue` : 'coût inconnu pour ce modèle') : `environ ${money(i.usage.cost)}`}</span>}{i.changes > 0 && <button type="button" onClick={() => show('history')}><Undo2 size={13} />{i.changes} fichier{i.changes > 1 ? 's' : ''} modifié{i.changes > 1 ? 's' : ''}</button>}</div>;
}

const KEEP = { read: 'lire', write: 'modifier', command: 'exécuter', app: 'ouvrir', web: 'consulter', connector: 'utiliser' };
const DANGER = { delete: 'Suppression', install: 'Installation', system: 'Modification du système', publish: 'Publication en ligne', database: 'Modification d’une base de données', opaque: 'Action difficile à vérifier', sensitive: 'Fichier sensible' };
function Permission({ p, more }: { p: PermissionRequest; more: number }) {
  const answer = (d: 'once' | 'project' | 'deny') => void attempt(() => call('permission.answer', p.id, d)), other = p.sessionId !== get().sessionId && get().sessions.find(s => s.id === p.sessionId);
  return <motion.section layout initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 8 }} className={`ask ${p.danger || p.final ? 'danger' : ''}`} role="alertdialog" aria-label="Autorisation demandée">
    <header>{p.danger || p.final ? <ShieldAlert size={18} /> : <Hand size={18} />}<b>{p.title}</b>{(p.danger || p.final) && <em>{p.danger ? DANGER[p.danger] : 'Effet sans retour'}</em>}{more > 0 && <small>{more} autre{more > 1 ? 's' : ''} en attente</small>}</header>
    {other && <small className="where">Discussion : {other.title}</small>}<pre>{p.detail}</pre>
    <footer><Button kind="main" onClick={() => answer('once')}>Une fois</Button>{!p.danger && !p.final && <Button onClick={() => answer('project')} title={`Autorise l’agent à ${KEEP[p.action]} sans redemander. ${p.label}`}>Pour ce projet</Button>}<Button kind="ghost" onClick={() => answer('deny')}>Refuser</Button><small>{p.final ? 'Sans retour possible : toujours confirmé, même en accès total.' : p.danger ? 'Action sensible : redemandée à chaque fois.' : `Pour ce projet : ${p.label}`}</small></footer>
  </motion.section>;
}
function Ask({ q }: { q: Question }) {
  const [v, setV] = useState(''), go = (a: string) => a.trim() && void attempt(() => call('question.answer', q.id, a));
  return <motion.section layout initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="ask"><b>{q.question}</b><div className="opts">{q.options.map(o => <Button key={o} onClick={() => go(o)}>{o}</Button>)}</div><form onSubmit={e => { e.preventDefault(); go(v); }}><input value={v} onChange={e => setV(e.target.value)} placeholder="Votre réponse" aria-label="Votre réponse" /><Button type="submit" disabled={!v.trim()}>Répondre</Button></form></motion.section>;
}

export async function attach(files: Iterable<File>) {
  for (const f of files) try {
    if (get().attachments.length >= 12) { toast('12 pièces jointes au maximum.', 'error'); return; }
    if (f.size > 25_000_000) throw new Error(`« ${f.name} » dépasse 25 Mo.`);
    let a: Attachment;
    if (/^image\/(png|jpeg|webp|gif|bmp)$/.test(f.type)) {
      const b = await createImageBitmap(f).catch(() => { throw new Error(`« ${f.name} » n’est pas une image lisible.`); }), k = Math.min(1, 1568 / Math.max(b.width, b.height)), c = document.createElement('canvas'); c.width = Math.round(b.width * k); c.height = Math.round(b.height * k); const x = c.getContext('2d')!; const png = f.type === 'image/png' && b.width * b.height * k * k < 900_000; if (!png) { x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); } x.drawImage(b, 0, 0, c.width, c.height); const mime = png ? 'image/png' : 'image/jpeg'; a = { name: f.name, kind: 'image', mime, data: c.toDataURL(mime, 0.88).split(',')[1] };
    } else a = await call('attachment.read', f.name, await toBase64(f));
    set(s => ({ attachments: [...s.attachments, a] }));
  } catch (e) { fail(e); }
}

export function Composer({ big }: { big?: boolean }) {
  const { draft, attachments, listening, settings, sessionId, running } = useApp(), ta = useRef<HTMLTextAreaElement>(null), file = useRef<HTMLInputElement>(null), busy = !!sessionId && running[sessionId] !== undefined, held = useApp(s => !!s.sessionId && !!s.pauses[s.sessionId]);
  useLayoutEffect(() => { const t = ta.current!; t.style.height = '0'; t.style.height = Math.min(t.scrollHeight, 260) + 'px'; }, [draft]);
  return <form className={`composer ${big ? 'big' : ''} ${held ? 'held' : ''}`} onSubmit={e => { e.preventDefault(); void send(); }}>
    {!!attachments.length && <div className="atts">{attachments.map((a, i) => <span key={i} className="att">{a.kind === 'image' ? <img src={`data:${a.mime};base64,${a.data}`} alt="" /> : <FileText size={15} />}<span>{a.name}</span><button type="button" aria-label={`Retirer ${a.name}`} onClick={() => set({ attachments: attachments.filter((_, j) => j !== i) })}><X size={13} /></button></span>)}</div>}
    <textarea id="composer" ref={ta} rows={1} autoFocus value={draft} aria-label="Votre demande" placeholder={held ? 'Une remarque avant de continuer ? (facultatif)' : busy ? 'Préparez la suite pendant que l’agent travaille' : big ? 'Décrivez ce que vous voulez obtenir' : 'Demandez une suite ou une correction'} onChange={e => set({ draft: e.target.value })}
      onPaste={e => { const f = [...e.clipboardData.files]; if (f.length) { e.preventDefault(); void attach(f); } }} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(); } }} />
    <div className="bar"><input ref={file} type="file" multiple hidden onChange={e => { void attach([...e.target.files!]); e.target.value = ''; }} /><Icon label="Joindre des fichiers" onClick={() => file.current!.click()}><Paperclip size={18} /></Icon>
      <Icon label={listening ? 'Arrêter la dictée' : 'Dicter (Ctrl+Maj+D)'} className={listening ? 'rec' : ''} aria-pressed={listening} onClick={() => void toggleVoice()}><Mic size={18} /></Icon>
      <button type="button" className="team" aria-pressed={settings.team} title="Un second agent contrôle le travail avant la conclusion" onClick={() => void saveSettings({ team: !settings.team })}><ShieldCheck size={15} />Vérificateur {settings.team ? 'activé' : 'désactivé'}</button><span className="sp" />
      {held ? <button type="submit" className="send go" title="Continuer (Entrée)"><Play size={14} fill="currentColor" />{draft.trim() || attachments.length ? 'Envoyer et continuer' : 'Continuer'}</button> : <button type="submit" className="send" aria-label="Envoyer" title={busy ? 'Une tâche est en cours' : 'Envoyer (Entrée)'} disabled={busy || (!draft.trim() && !attachments.length)}><ArrowUp size={19} /></button>}</div>
  </form>;
}

const IDEAS = [
  { I: Globe, t: 'Un site avec aperçu', p: 'Crée un site d’une page pour présenter mon établissement : accueil, programmes, contact. Il doit être parfait sur téléphone. Vérifie-le avant de conclure.' },
  { I: GraduationCap, t: 'Un examen MYP et son corrigé', p: 'Prépare un examen MYP de mathématiques, 4e année, critères A à D, 32 points, avec un corrigé séparé. Vérifie tous les calculs.' },
  { I: BookOpen, t: 'Une fiche de révision', p: 'Rédige une fiche de révision d’une page sur le théorème de Pythagore, avec un schéma et trois exercices corrigés.' },
  { I: Wrench, t: 'Corriger un projet', p: 'Examine ce projet, lance ses tests, corrige les erreurs et explique-moi simplement ce qui n’allait pas.' },
];
export function Home() {
  const s = useApp(), p = project(s), key = s.providers.some(x => x.hasKey), h = new Date().getHours(), recent = s.sessions.filter(x => x.projectId === s.projectId).slice(0, 4);
  return <div className="home"><motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45, ease: [0.2, 0.8, 0.2, 1] }}>
    <Logo src={s.settings.logo} size={44} /><h1>{h < 18 && h > 4 ? 'Bonjour' : 'Bonsoir'}{s.settings.userName && ` ${s.settings.userName}`}, que faut-il faire&nbsp;?</h1>
    <p className="lead">L’agent travaille dans <button type="button" onClick={() => set({ projectDialog: 'edit' })}>{p?.name}</button>{{ ask: ' et vous demande votre accord avant d’agir.', partial: '. Il est libre dans les dossiers choisis et demande ailleurs.', full: '. L’accès total est activé : seul l’irréversible est confirmé.' }[s.access.mode]}</p>
    {!key && <div className="callout"><span>Aucune clé n’est enregistrée : l’agent ne peut pas encore répondre.</span><Button kind="main" small onClick={() => set({ settingsTab: 'models' })}>Ajouter ma clé</Button></div>}
    <Composer big /><div className="ideas">{IDEAS.map(i => <button key={i.t} type="button" onClick={() => { set({ draft: i.p }); document.querySelector<HTMLTextAreaElement>('#composer')?.focus(); }}><i.I size={15} />{i.t}</button>)}</div>
    {!!recent.length && <div className="recent"><h2>Reprendre</h2>{recent.map(r => <button key={r.id} type="button" onClick={() => void openSession(r.id)}><span>{r.title}</span><small>{new Date(r.updatedAt).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })}</small></button>)}</div>}
  </motion.div></div>;
}

/** Seules les lignes arrivées en direct s'animent, pas celles d'une discussion qu'on rouvre. */
let openedAt = 0;
const Line = ({ children }: { children: ReactNode }) => { const [fresh] = useState(() => performance.now() - openedAt > 500); return <div className={fresh ? 'item fresh' : 'item'}>{children}</div>; };

export function Chat() {
  const { items, sessionId, running, permissions, questions, pauses } = useApp(), box = useRef<HTMLDivElement>(null), stick = useRef(true), phase = sessionId ? running[sessionId] : undefined, busy = phase !== undefined, held = sessionId ? pauses[sessionId] : undefined, shown = useRef<string | null>(null); if (shown.current !== sessionId) { shown.current = sessionId; openedAt = performance.now(); }
  useEffect(() => { stick.current = true; }, [sessionId]);
  useLayoutEffect(() => { const b = box.current; if (b && stick.current) b.scrollTop = b.scrollHeight; }, [items, permissions, questions, busy, held]);
  const mine = permissions.find(p => p.sessionId === sessionId), first = mine ?? permissions[0];
  const qs = questions.filter(q => q.sessionId === sessionId);
  return <div className="chat">
    {sessionId ? <div className="log" ref={box} onScroll={e => { const b = e.currentTarget; stick.current = b.scrollHeight - b.scrollTop - b.clientHeight < 80; }}><div className={`thread ${busy ? (held ? 'held' : mine || qs.length ? '' : 'busy') : ''}`} role="log" aria-live="off">{items.map((i, k) => <Line key={i.id}><Row i={i} last={k >= items.length - 2} running={busy} /></Line>)}{busy && <div className="phase" role="status"><span className="dot"><i /></span>{held ? (held.state === 'pending' ? 'Fin de l’action en cours' : 'En pause') : mine ? 'En attente de votre accord' : qs.length ? 'En attente de votre réponse' : phase}</div>}</div></div> : <Home />}
    <div className="dock"><AnimatePresence mode="popLayout">{first && <Permission key={first.id} p={first} more={permissions.length - 1} />}{qs[0] && <Ask key={qs[0].id} q={qs[0]} />}</AnimatePresence>
      <PauseCard /><Progress />
      {sessionId && <Composer />}</div>
  </div>;
}
