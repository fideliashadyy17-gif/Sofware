import { motion } from 'motion/react';
import { css } from '@codemirror/lang-css'; import { html } from '@codemirror/lang-html'; import { javascript } from '@codemirror/lang-javascript'; import { json } from '@codemirror/lang-json'; import { markdown } from '@codemirror/lang-markdown'; import { python } from '@codemirror/lang-python';
import CodeMirror from '@uiw/react-codemirror';
import { FitAddon } from '@xterm/addon-fit';
import { Terminal as XTerm } from '@xterm/xterm';
import { diffLines } from 'diff';
import { Check, ChevronRight, ExternalLink, File, FileText, Folder, FolderOpen, History, Library, ListChecks, Monitor, MonitorPlay, Plus, RotateCw, Save, Smartphone, SquareTerminal, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { FileChange, FileNode } from '../shared/types';
import { call, onEvent, PHONE, type ApiError } from './bridge';
import { BankTab } from './bank';
import { Documents } from './docs';
import { PdfView } from './pdfview';
import { attempt, fail, get, project, set, toast, useApp, type Tab } from './store';
import { ago, Button, count, Empty, Icon, money, Segmented, Sure } from './ui';

const ALL: { id: Tab; label: string; I: typeof File }[] = [{ id: 'plan', label: 'Plan', I: ListChecks }, { id: 'files', label: 'Fichiers', I: Folder }, { id: 'preview', label: 'Aperçu', I: MonitorPlay }, { id: 'docs', label: 'Documents', I: FileText }, { id: 'terminal', label: 'Terminal', I: SquareTerminal }, { id: 'history', label: 'Historique', I: History }, { id: 'bank', label: 'Banque', I: Library }];
export const TABS = PHONE ? ALL.filter(t => t.id !== 'terminal') : ALL;

export function Panel() {
  const { tab, projectId } = useApp(), [seen, setSeen] = useState(false); useEffect(() => { if (tab === 'terminal') setSeen(true); }, [tab]);
  return <aside className="panel" aria-label="Espace de travail"><nav role="tablist">{TABS.map(({ id, label, I }, i) => <button key={id} role="tab" type="button" aria-selected={tab === id} title={`${label} (Ctrl+${i + 1})`} onClick={() => set({ tab: id })}>{tab === id && <motion.i className="pill" layoutId="onglet" transition={{ duration: 0.22, ease: [0.2, 0.8, 0.2, 1] }} />}<I size={16} /><span>{label}</span></button>)}<Icon label="Masquer le panneau (Ctrl+J)" onClick={() => set({ panel: false })}><X size={16} /></Icon></nav>
    <div className="pane" role="tabpanel">{tab === 'plan' && <Plan />}{tab === 'files' && <Files key={projectId} />}{tab === 'preview' && <Preview key={projectId} />}{tab === 'docs' && <Documents key={projectId} />}{tab === 'history' && <Changes />}{tab === 'bank' && <BankTab />}
      {(seen || tab === 'terminal') && <div className="keep" hidden={tab !== 'terminal'}><Terminals key={projectId} active={tab === 'terminal'} /></div>}</div></aside>;
}

function Plan() {
  const { plan, usage, run, settings, sessionId, running } = useApp(), busy = sessionId && running[sessionId] !== undefined, b = settings.budget, cost = busy ? run : usage;
  return <div className="plan">{plan.length ? <ol>{plan.map(t => <li key={t.id} className={t.status}><span>{t.status === 'done' ? <Check size={14} /> : t.status === 'doing' && busy ? <i className="spin" /> : null}</span><p>{t.title}</p></li>)}</ol> : <Empty title="Pas encore de plan">Pour une tâche en plusieurs étapes, l’agent écrit son plan ici et coche ce qui est terminé.</Empty>}
    <section className="cost"><h3>{busy ? 'Tâche en cours' : 'Cette discussion'}</h3><dl><div><dt>Coût estimé</dt><dd>{cost.unpriced && !cost.cost ? 'inconnu' : money(cost.cost)}</dd></div><div><dt>Jetons lus</dt><dd>{count(cost.input)}</dd></div><div><dt>Jetons écrits</dt><dd>{count(cost.output)}</dd></div></dl>
      {busy && b.taskUsd > 0 && <div className="meter" role="meter" aria-valuenow={run.cost} aria-valuemax={b.taskUsd} aria-label="Part du budget utilisée"><i style={{ width: `${Math.min(100, (run.cost / b.taskUsd) * 100)}%` }} /></div>}<small>{cost.unpriced > 0 && 'Ce modèle n’indique pas son prix : seule la limite en jetons s’applique. '}{b.taskUsd > 0 ? `L’agent s’arrête à ${money(b.taskUsd)} par tâche.` : 'Aucun budget par tâche.'} <button type="button" onClick={() => set({ settingsTab: 'budget' })}>Modifier</button></small></section></div>;
}

// ── Fichiers ──
function Tree({ dir, depth, open, toggle }: { dir: string; depth: number; open: Set<string>; toggle: (p: string) => void }) {
  const { projectId, filesTick, file } = useApp(), [l, setL] = useState<FileNode[] | null>(null);
  useEffect(() => { let on = true; call('files.list', projectId, dir).then(x => on && setL(x), () => on && setL([])); return () => { on = false; }; }, [projectId, dir, filesTick]);
  if (!l) return null; if (!l.length && !depth) return <Empty title="Projet vide">Déposez des fichiers dans la fenêtre ou demandez à l’agent d’en créer.</Empty>;
  return <ul>{l.map(n => <li key={n.path}><button type="button" style={{ paddingLeft: 10 + depth * 14 }} aria-expanded={n.dir ? open.has(n.path) : undefined} className={file === n.path ? 'on' : ''} onClick={() => { if (n.dir) toggle(n.path); else if (n.path !== file && (!get().dirtyFile || confirm('Abandonner les modifications non enregistrées ?'))) set({ file: n.path, dirtyFile: false }); }}>{n.dir ? <ChevronRight size={14} className="chev" /> : <span className="gap" />}{n.dir ? (open.has(n.path) ? <FolderOpen size={16} /> : <Folder size={16} />) : <File size={16} />}<span>{n.name}</span></button>{n.dir && open.has(n.path) && <Tree dir={n.path} depth={depth + 1} open={open} toggle={toggle} />}</li>)}</ul>;
}
const lang = (p: string) => { const e = p.split('.').pop()!.toLowerCase(); return ['js', 'jsx', 'mjs', 'cjs'].includes(e) ? [javascript({ jsx: true })] : ['ts', 'tsx'].includes(e) ? [javascript({ jsx: true, typescript: true })] : e === 'css' ? [css()] : ['html', 'htm', 'svg', 'vue'].includes(e) ? [html()] : e === 'json' ? [json()] : e === 'md' ? [markdown()] : e === 'py' ? [python()] : []; };
function Files() {
  const s = useApp(), { file } = s, [open, setOpen] = useState(() => new Set<string>());
  const toggle = (p: string) => setOpen(o => { const n = new Set(o); if (!n.delete(p)) n.add(p); return n; });
  return <div className={`files ${file ? 'split' : ''}`}><div className="tree"><header><b>{project(s)?.name}</b><Icon label="Ouvrir le dossier" onClick={() => void attempt(() => call('files.open', s.projectId, '.'))}><FolderOpen size={16} /></Icon></header><Tree dir="" depth={0} open={open} toggle={toggle} /></div>{file && <Editor key={file} path={file} />}</div>;
}
function Editor({ path }: { path: string }) {
  const { projectId, filesTick, dirtyFile, sessionId } = useApp(), [d, setD] = useState<Awaited<ReturnType<typeof load>> | null>(null), [v, setV] = useState(''), [err, setErr] = useState(''), ext = useMemo(() => lang(path), [path]), dark = useDark(), disk = useRef('');
  const load = () => call('files.read', projectId, path);
  useEffect(() => { let on = true; load().then(x => { if (!on) return; setErr(''); if (x.kind === 'text') { if (get().dirtyFile) { if (x.data !== disk.current) toast(`« ${path} » a aussi changé sur le disque.`, 'info', 'Enregistrer remplacera cette autre version.'); return; } disk.current = x.data; setV(x.data); } setD(x); }, e => on && setErr(e.message)); return () => { on = false; }; }, [path, filesTick]);
  const save = () => attempt(async () => { const w = v; disk.current = w; await call('files.write', projectId, path, w, sessionId ?? undefined); set({ dirtyFile: false }); toast('Fichier enregistré.', 'ok'); });
  return <div className="editor" onKeyDown={e => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); void save(); } }}><header><b title={path}>{path}{dirtyFile && ' •'}</b>{d?.kind === 'text' && <Button small kind={dirtyFile ? 'main' : 'ghost'} disabled={!dirtyFile} onClick={() => void save()}><Save size={14} />Enregistrer</Button>}<Icon label="Afficher dans l’Explorateur" onClick={() => void attempt(() => call('files.reveal', projectId, path))}><ExternalLink size={16} /></Icon><Icon label="Fermer le fichier" onClick={() => { if (!dirtyFile || confirm('Abandonner les modifications non enregistrées ?')) set({ file: null, dirtyFile: false }); }}><X size={16} /></Icon></header>
    <div className="ed">{err ? <Empty title="Lecture impossible">{err}</Empty> : !d ? null : d.kind === 'text' ? <CodeMirror value={v} onChange={x => { setV(x); set({ dirtyFile: x !== disk.current }); }} extensions={ext} theme={dark ? 'dark' : 'light'} height="100%" /> : d.kind === 'image' ? <div className="pic"><img src={d.data} alt={path} /></div> : d.kind === 'pdf' ? <PdfView data={d.data} /> : <Empty title="Aperçu indisponible">Ce type de fichier s’ouvre avec son application habituelle.<br /><Button onClick={() => void attempt(() => call('files.open', projectId, path))}>Ouvrir</Button></Empty>}</div></div>;
}
const useDark = () => { const t = useApp(s => s.settings.theme); return useMemo(() => getComputedStyle(document.documentElement).colorScheme === 'dark', [t]); };

// ── Aperçu ──
function Preview() {
  const { projectId, procs } = useApp(), live = Object.values(procs).filter(p => p.running && p.url && p.projectId === projectId), [base, setBase] = useState(''), [src, setSrc] = useState(''), [mode, setMode] = useState<'pc' | 'tel'>(PHONE ? 'tel' : 'pc'), [n, setN] = useState(0), box = useRef<HTMLDivElement>(null), [w, setW] = useState({ w: 0, h: 0 });
  useEffect(() => { let on = true; call('preview.start', projectId).then(u => { if (on) setBase(u); }, fail); return () => { on = false; }; }, [projectId]);
  const newest = live.at(-1)?.url; useEffect(() => { setSrc(''); }, [newest]);
  useLayoutEffect(() => { const o = new ResizeObserver(([e]) => setW({ w: e.contentRect.width, h: e.contentRect.height })); o.observe(box.current!); return () => o.disconnect(); }, []);
  const url = src || newest || base, tel = mode === 'tel', vw = tel ? 390 : Math.max(1200, w.w), k = tel ? Math.min(1, (w.h - 40) / 844, (w.w - 40) / 390) : w.w / vw, vh = tel ? 844 : w.h / k;
  return <div className="preview"><header><Segmented label="Taille d’écran" value={mode} onChange={setMode} options={[{ id: 'pc', title: 'Ordinateur', label: <Monitor size={16} /> }, { id: 'tel', title: 'Téléphone', label: <Smartphone size={16} /> }]} />
    <select aria-label="Page affichée" value={url} onChange={e => setSrc(e.target.value)}>{live.map(p => <option key={p.id} value={p.url}>{p.url} ({p.command})</option>)}{base && <option value={base}>Fichiers du projet</option>}</select>
    <Icon label="Recharger" onClick={() => setN(n + 1)}><RotateCw size={16} /></Icon><Icon label="Ouvrir dans le navigateur" disabled={!url} onClick={() => void attempt(() => call('preview.external', url))}><ExternalLink size={16} /></Icon></header>
    <div className={`stage ${mode}`} ref={box}>{url && w.w > 0 && <div className="device" style={{ width: vw * k, height: vh * k }}><iframe key={url + n} src={url} title="Aperçu du projet" sandbox="allow-scripts allow-same-origin allow-forms allow-modals" style={{ width: vw, height: vh, transform: `scale(${k})` }} /></div>}</div></div>;
}

// ── Terminal ──
function Terminals({ active }: { active: boolean }) {
  const { procs, projectId } = useApp(), list = Object.values(procs).filter(p => p.projectId === projectId), [cur, setCur] = useState('term'), [n, setN] = useState(0), p = list.find(x => x.id === cur), log = useRef<HTMLPreElement>(null);
  useLayoutEffect(() => { if (log.current) log.current.scrollTop = log.current.scrollHeight; }, [p?.log]);
  return <div className="terms"><header><button type="button" aria-pressed={cur === 'term'} onClick={() => setCur('term')}>PowerShell</button>{list.map(x => <button key={x.id} type="button" aria-pressed={cur === x.id} onClick={() => setCur(x.id)} title={x.command}><i className={x.running ? 'live' : ''} />{x.command.slice(0, 26)}</button>)}<span className="sp" />{cur === 'term' ? <Icon label="Nouveau terminal" onClick={() => setN(n + 1)}><Plus size={16} /></Icon> : p?.running && <Button small kind="danger" onClick={() => void attempt(() => call('proc.stop', p.id))}>Arrêter</Button>}</header>
    <div hidden={cur !== 'term'} className="keep"><Term key={n} active={active && cur === 'term'} /></div>{p && <pre className="log2" ref={log}>{p.log || 'Aucune sortie pour le moment.'}</pre>}</div>;
}
function Term({ active }: { active: boolean }) {
  const el = useRef<HTMLDivElement>(null), projectId = get().projectId, fit = useRef<() => void>(() => {}), x = useRef<XTerm>(null), theme = useApp(s => s.settings.theme);
  const colors = () => { const c = getComputedStyle(document.documentElement), v = (n: string) => c.getPropertyValue(n).trim(); return { background: v('--side'), foreground: v('--ink'), cursor: v('--accent'), cursorAccent: v('--side'), selectionBackground: v('--select') }; };
  useEffect(() => { if (x.current) x.current.options.theme = colors(); }, [theme]);
  useEffect(() => {
    const t = new XTerm({ fontFamily: '"JetBrains Mono Variable", Consolas, monospace', fontSize: 13, cursorBlink: true, minimumContrastRatio: 4.5, theme: colors(), scrollback: 5000 }), f = new FitAddon(); t.loadAddon(f); t.open(el.current!); x.current = t; let id = '', dead = false; const early: { id: string; data: string }[] = [];
    listeners.add(on); function on(k: string, d: any) { if (!id) { if (k === 'term') early.push(d); return; } if (d.id !== id) return; if (k === 'term') t.write(d.data); else t.write('\r\n[Terminal fermé. Utilisez + pour en ouvrir un autre.]\r\n'); }
    fit.current = () => { if (el.current?.offsetParent) { f.fit(); if (id) void call('term.resize', id, t.cols, t.rows); } }; fit.current();
    call('term.open', projectId, t.cols || 80, t.rows || 24).then(i => { if (dead) return void call('term.close', i); id = i; early.filter(e => e.id === i).forEach(e => t.write(e.data)); fit.current(); }, e => t.write(`\r\n${(e as ApiError).message}\r\n`));
    // Les frappes partent une à une, dans l'ordre : ce qui arrive pendant un envoi est regroupé.
    let queue = '', busy = false; t.onData(async d => { if (!id) return; queue += d; if (busy) return; busy = true; try { while (queue) { const q = queue; queue = ''; await call('term.write', id, q); } } catch (e) { queue = ''; fail(e); } finally { busy = false; } }); t.attachCustomKeyEventHandler(e => { if (e.type === 'keydown' && e.ctrlKey && e.key === 'c' && t.hasSelection()) { void navigator.clipboard.writeText(t.getSelection()); return false; } if (e.ctrlKey && (e.key === 'v' || /^[nkj,.]$/i.test(e.key) || /^Digit[1-6]$/.test(e.code))) return false; return true; });
    const o = new ResizeObserver(() => fit.current()); o.observe(el.current!); return () => { dead = true; o.disconnect(); listeners.delete(on); t.dispose(); if (id) void call('term.close', id); };
  }, []);
  useEffect(() => { if (active) { fit.current(); x.current?.focus(); } }, [active]);
  return <div className="xt" ref={el} />;
}
const listeners = new Set<(k: string, d: any) => void>(); onEvent((k, d) => { if (k === 'term' || k === 'termExit') listeners.forEach(l => l(k, d)); });

// ── Historique ──
function Changes() {
  const { sessionId, changesTick, projects, projectId } = useApp(), [l, setL] = useState<FileChange[]>([]), [view, setView] = useState<string | null>(null), root = projects.find(p => p.id === projectId)?.path ?? '';
  useEffect(() => { let on = true; const ids = [sessionId, `utilisateur-${projectId}`].filter(Boolean) as string[]; Promise.all(ids.map(i => call('changes.list', i))).then(x => on && setL(x.flat().sort((a, b) => a.ts - b.ts)), fail); return () => { on = false; }; }, [sessionId, projectId, changesTick]);
  const runs = useMemo(() => { const m = new Map<string, FileChange[]>(); for (const c of l) m.set(c.runId, [...(m.get(c.runId) ?? []), c]); return [...m.entries()].reverse(); }, [l]);
  const toggle = async (c: FileChange, force = false): Promise<void> => { try { await call('changes.toggle', c.id, force); } catch (e: any) { if (e.code === 'conflict' && !force) { if (confirm(`${e.message}\n\nRemplacer quand même par cette version ?`)) return toggle(c, true); } else fail(e); } };
  const rel = (p: string) => (p.startsWith(root) ? p.slice(root.length + 1) : p);
  return <div className="changes">{!runs.length && <Empty title="Aucune modification">Chaque fichier modifié est sauvegardé avant le changement. Vous pourrez tout annuler ici.</Empty>}{runs.map(([id, cs]) => <section key={id}><header><div><b>{id === 'utilisateur' ? 'Vos modifications' : `Tâche, ${ago(cs[0].ts)}`}</b><small>{cs.length} modification{cs.length > 1 ? 's' : ''}</small></div>{id !== 'utilisateur' && sessionId && cs.some(c => !c.undone) && <Sure ask="Confirmer l’annulation" onYes={() => void attempt(async () => { const r = await call('changes.undoAll', sessionId, id); toast(`${r.undone} modification${r.undone > 1 ? 's' : ''} annulée${r.undone > 1 ? 's' : ''}.`, r.failed.length ? 'info' : 'ok', r.failed.length ? `À revoir, car modifiés depuis : ${r.failed.join(', ')}` : undefined); })}>Tout annuler</Sure>}</header>
    <ul>{[...cs].reverse().map(c => <li key={c.id} className={c.undone ? 'undone' : ''}><button type="button" aria-expanded={view === c.id} onClick={() => setView(view === c.id ? null : c.id)}><ChevronRight size={14} className="chev" /><em className={c.before === null ? 'add' : c.after === null ? 'del' : ''}>{c.before === null ? 'créé' : c.after === null ? 'supprimé' : 'modifié'}</em><span>{rel(c.path)}</span></button><Button small kind="ghost" onClick={() => void toggle(c)}>{c.undone ? 'Rétablir' : 'Annuler'}</Button>{view === c.id && <Diff id={c.id} />}</li>)}</ul></section>)}</div>;
}
function Diff({ id }: { id: string }) {
  const [d, setD] = useState<{ t: string; op: string }[] | null>(null);
  useEffect(() => { call('changes.view', id).then(({ before, after }) => { if (/\0/.test((before ?? '') + (after ?? ''))) return setD([{ t: 'Fichier binaire.', op: 'gap' }]); const out: { t: string; op: string }[] = []; const parts = diffLines(before ?? '', after ?? '', { maxEditLength: 4000 }) ?? [{ value: after ?? '', added: true, removed: false }]; for (const p of parts) { const ls = p.value.replace(/\n$/, '').split('\n'); if (p.added || p.removed) out.push(...ls.map(t => ({ t, op: p.added ? 'add' : 'del' }))); else if (ls.length > 7) out.push(...ls.slice(0, 3).map(t => ({ t, op: '' })), { t: `${ls.length - 6} lignes identiques`, op: 'gap' }, ...ls.slice(-3).map(t => ({ t, op: '' }))); else out.push(...ls.map(t => ({ t, op: '' }))); } setD(out.slice(0, 1500)); }, fail); }, [id]);
  return <pre className="diff">{d?.map((l, i) => <div key={i} className={l.op}>{l.t || ' '}</div>)}</pre>;
}
