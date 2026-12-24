/** Bibliothèque : tout ce qui a été ajouté ou créé, retrouvé au même endroit. */
import { AudioLines, ExternalLink, File as FileI, FileText, FolderOpen, Image as Img, MoreHorizontal, Paperclip, Search, Trash2, X } from 'lucide-react';
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import type { LibItem, LibKind } from '../shared/library';
import { attach, joinAgain } from './attach';
import { call } from './bridge';
import { attempt, get, openProject, set, toast, useApp } from './store';
import { ago, Button, Empty, Icon, Modal, Pop } from './ui';

const KINDS: { id: '' | LibKind; t: string }[] = [{ id: '', t: 'Tout' }, { id: 'image', t: 'Images' }, { id: 'audio', t: 'Audios' }, { id: 'document', t: 'Documents' }, { id: 'autre', t: 'Autres' }];
const ICON = { image: Img, audio: AudioLines, document: FileText, autre: FileI }, FROM = { joint: 'Ajouté', discussion: 'Joint à une discussion', créé: 'Créé avec l’agent', projet: 'Projet' }, fold = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const weight = (n: number) => (n < 1000 ? `${n} octets` : n < 1e6 ? `${Math.round(n / 1000)} Ko` : `${(n / 1e6).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} Mo`), MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp', avif: 'image/avif', svg: 'image/svg+xml' };
const ext = (n: string) => n.split('.').pop()!.toLowerCase();
async function bytes(id: string): Promise<File> { const l: Blob[] = []; let at = 0, name = ''; for (;;) { const r = await call('library.read', id, at), b = Uint8Array.from(atob(r.data), c => c.charCodeAt(0)); l.push(new Blob([b])); at += b.length; name = r.name; if (at >= r.size || !b.length) return new File(l, name, { type: MIME[ext(name)] ?? '' }); } }

/** Image réduite, chargée seulement quand elle entre dans la page. */
function Thumb({ i }: { i: LibItem }) {
  const ref = useRef<HTMLSpanElement>(null), [src, setSrc] = useState(''), I = ICON[i.kind], can = i.kind === 'image' && (i.id.startsWith('s:') || (!!MIME[ext(i.name)] && (i.size ?? 0) < 15e6));
  useEffect(() => { if (!can) return; let on = true, url = ''; const o = new IntersectionObserver(e => { if (!e[0].isIntersecting) return; o.disconnect(); void (async () => { if (i.id.startsWith('s:')) { const a = await call('library.joined', i.id); if (on) setSrc(`data:${a.mime};base64,${a.data}`); } else { const f = await bytes(i.id); if (on) setSrc(url = URL.createObjectURL(f)); } })().catch(() => {}); }, { rootMargin: '200px' }); o.observe(ref.current!); return () => { on = false; o.disconnect(); if (url) URL.revokeObjectURL(url); }; }, [i.id, i.at]);
  return <span className="thumb" ref={ref}>{src ? <img src={src} alt="" onError={() => setSrc('')} /> : <I size={18} />}</span>;
}
const leave = () => set({ library: false });
async function open(i: LibItem) {
  if (i.id.startsWith('s:')) return set({ preview: await call('library.joined', i.id) });
  if (i.id.startsWith('d:')) { const m = (await call('docs.get', i.id.slice(2))).meta; if (m.projectId !== get().projectId) await openProject(m.projectId); if (get().projectId === m.projectId) set({ tab: 'docs', panel: true, docId: m.id }); return; }
  await call('library.show', i.id);
}
async function reuse(i: LibItem) {
  if (i.kind === 'audio' && !i.text && get().audio) return toast('Terminez d’abord avec l’audio ouvert.', 'error'); if (get().attachments.length >= 12) return toast('12 pièces jointes au maximum.', 'error');
  if (i.id.startsWith('s:')) joinAgain({ ...(await call('library.joined', i.id)), lib: i.id }); else { if (i.kind !== 'audio' && (i.size ?? 0) > 25e6) return toast(`« ${i.name} » dépasse 25 Mo.`, 'error'); await attach([await bytes(i.id)], i.id); }
  if (get().attachments.length || get().audio) { leave(); setTimeout(() => document.querySelector<HTMLTextAreaElement>('#composer')?.focus(), 50); }
}
const what = (i: LibItem) => (i.id.startsWith('s:') ? 'Il disparaîtra de la bibliothèque. La discussion garde sa copie : supprimez la discussion pour l’effacer aussi.' : i.id.startsWith('d:') ? 'Le document et toutes ses versions seront supprimés. Ses fichiers PDF et Word iront dans la corbeille de Windows.' : i.id.startsWith('p:') ? `Le fichier quittera le projet « ${i.where} » et ira dans la corbeille de Windows.` : 'Le fichier ira dans la corbeille de Windows. Les messages déjà envoyés ne changent pas.');

export function LibraryPage() {
  const { filesTick, docsTick, libTick, sessions } = useApp(), [l, setL] = useState<LibItem[] | null>(null), [more, setMore] = useState(false), [q, setQ] = useState(''), dq = useDeferredValue(q), [kind, setK] = useState<'' | LibKind>(''), [n, setN] = useState(80), [gone, setGone] = useState<LibItem | null>(null), [busy, setB] = useState('');
  useEffect(() => { let on = true; const t = setTimeout(() => void attempt(async () => { const r = await call('library.list'); if (on) { setL(r.items); setMore(r.more); } }), l ? 400 : 0); return () => { on = false; clearTimeout(t); }; }, [filesTick, docsTick, libTick, sessions.length]);
  const index = useMemo(() => new Map((l ?? []).map(i => [i.id, fold(`${i.name} ${i.where ?? ''} ${FROM[i.from]}`)])), [l]), hit = useMemo(() => { const w = fold(dq).split(/\s+/).filter(Boolean); return (l ?? []).filter(i => w.every(x => index.get(i.id)!.includes(x))); }, [l, dq, index]), found = hit.filter(i => !kind || i.kind === kind); useEffect(() => setN(80), [dq, kind]);
  const act = async (i: LibItem, f: (i: LibItem) => Promise<unknown>) => { setB(i.id); await attempt(() => f(i)); setB(''); };
  return <section className="lib" aria-label="Bibliothèque"><header><h1>Bibliothèque</h1><span className="sp" /><Icon label="Fermer la bibliothèque" onClick={leave}><X size={18} /></Icon></header>
    <div className="lib-find"><label className="find"><Search size={16} /><input value={q} onChange={e => setQ(e.target.value)} placeholder="Rechercher un fichier, un projet, une discussion" aria-label="Rechercher dans la bibliothèque" /></label><div className="seg" role="group" aria-label="Type de fichier">{KINDS.map(k => <button key={k.id} type="button" aria-pressed={kind === k.id} onClick={() => setK(k.id)}>{k.t}{l && <small>{(k.id ? hit.filter(i => i.kind === k.id) : hit).length}</small>}</button>)}</div></div>
    {!l ? <p className="sub lib-wait"><i className="spin" /> Lecture de vos fichiers</p> : !found.length ? (l.length ? <Empty title="Aucun résultat">Essayez un autre mot ou un autre type de fichier.</Empty> : <Empty title="Rien ici pour l’instant">Les fichiers que vous joignez et ceux que l’agent crée apparaîtront sur cette page.</Empty>) : <ul>{found.slice(0, n).map(i => <li key={i.id}>
      <button type="button" className="lib-open" disabled={busy === i.id} title={`Ouvrir « ${i.name} »`} onClick={() => void act(i, open)}><Thumb i={i} /><span><b>{i.name}</b><small>{[FROM[i.from], i.where, i.size !== undefined && (i.text ? 'texte' : weight(i.size)), ago(i.at)].filter(Boolean).join(' · ')}</small></span></button>
      {!i.bare && <Button small kind="ghost" busy={busy === i.id} title="Joindre à votre message" onClick={() => void act(i, reuse)}><Paperclip size={14} />Réutiliser</Button>}
      {!i.id.startsWith('s:') && !i.bare ? <Pop align="right" button={({ open: o, toggle }) => <Icon label={`Plus d’actions pour ${i.name}`} aria-expanded={o} onClick={toggle}><MoreHorizontal size={16} /></Icon>}>{close => <><button type="button" className="opt" onClick={() => { close(); void act(i, () => call('library.show', i.id)); }}><ExternalLink size={16} /><span>Ouvrir avec Windows</span></button><button type="button" className="opt" onClick={() => { close(); void act(i, () => call('library.show', i.id, true)); }}><FolderOpen size={16} /><span>Afficher dans le dossier</span></button></>}</Pop> : <i className="gap" />}
      <Icon label={`Supprimer ${i.name}`} onClick={() => setGone(i)}><Trash2 size={16} /></Icon></li>)}</ul>}
    {(found.length > n || more) && <footer>{found.length > n && <Button onClick={() => setN(n + 200)}>Afficher la suite</Button>}{more && <small>Un projet contient plus de 3 000 fichiers : seuls les premiers sont affichés.</small>}</footer>}
    {gone && <Modal title={gone.id.startsWith('s:') ? 'Retirer cet élément ?' : 'Supprimer ce fichier ?'} onClose={() => setGone(null)} footer={<><span className="sp" /><Button kind="ghost" data-focus onClick={() => setGone(null)}>Annuler</Button><Button kind="danger" onClick={() => { const i = gone; setGone(null); void act(i, async i => { await call('library.remove', i.id); setL(x => x && x.filter(y => y.id !== i.id)); if (i.id === `d:${get().docId}`) set({ docId: null }); set(s => ({ docsTick: s.docsTick + 1 })); toast(i.id.startsWith('s:') ? 'Élément retiré.' : 'Fichier supprimé.', 'ok', i.name); }); }}>{gone.id.startsWith('s:') ? 'Retirer' : 'Supprimer'}</Button></>}><p><b>{gone.name}</b></p><p className="sub">{what(gone)}</p></Modal>}
  </section>;
}
