/** Les quatre actions de l'accueil : une courte fiche déjà remplie, puis l'agent travaille. */
import { AudioLines, Eye, FileCheck, FileUp, Globe, GraduationCap, Mic, Paperclip } from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';
import { examPrompt, fixPrompt, isCut, isMaths, MATHS, points, sitePrompt, type Criterion, type ExamForm, type SiteForm } from '../shared/actions';
import type { Attachment, Settings } from '../shared/types';
import { one } from './attach';
import { importAudio } from './audio';
import { fail, get, hasKey, newSession, saveSettings, send, set, useApp } from './store';
import { Button, Field, Modal, Segmented } from './ui';

const AUDIO = 'audio/*,.mp3,.m4a,.wav,.ogg,.opus,.flac,.aac,.webm', DOC = '.pdf,.docx';
/** Ouvre le sélecteur de Windows. Rien si l'utilisateur annule. */
const pick = (accept: string) => new Promise<File | undefined>(r => { const i = document.createElement('input'); i.type = 'file'; i.accept = accept; i.onchange = () => r(i.files?.[0]); i.oncancel = () => r(undefined); i.click(); });
async function pickPdf() { const f = await pick(DOC); if (!f) return; set({ action: { kind: 'pdf', name: f.name } }); try { const atts = await one(f, 0); if (get().action?.kind === 'pdf') set({ action: { kind: 'pdf', name: f.name, atts } }); } catch (e) { set({ action: null }); fail(e); } }
export const ACTIONS: { I: typeof Globe; t: string; s: string; go: () => void }[] = [
  { I: GraduationCap, t: 'Créer un examen', s: 'Sujet et corrigé séparés', go: () => set({ action: { kind: 'exam' } }) },
  { I: Globe, t: 'Créer un site', s: 'Avec aperçu sur téléphone', go: () => set({ action: { kind: 'site' } }) },
  { I: AudioLines, t: 'Résumer un audio', s: 'Fichier ou enregistrement', go: () => set({ action: { kind: 'audio' } }) },
  { I: FileCheck, t: 'Corriger un PDF', s: 'Document ou copie d’élève', go: () => void pickPdf() },
];
export const ActionCards = () => <div className="acts" role="group" aria-label="Actions rapides">{ACTIONS.map(a => <button key={a.t} type="button" onClick={a.go}><a.I size={20} strokeWidth={1.7} /><b>{a.t}</b><small>{a.s}</small></button>)}</div>;

const close = () => set({ action: null });
/** Lance la demande dans une nouvelle discussion. Les pièces jointes déjà posées sur l'accueil servent aussi. */
async function launch(text: string, atts: Attachment[], own = false) {
  if (!hasKey()) return; if (get().sessionId) newSession(); if (!(await send(text, atts))) return; close(); if (!own) set(s => ({ attachments: s.attachments.filter(a => !atts.includes(a)) }));
}
const remember = (q: NonNullable<Settings['quick']>) => void saveSettings({ quick: { ...get().settings.quick, ...q } });
const Form = ({ title, go, label, ready, children }: { title: string; go: () => void; label: string; ready: boolean; children: ReactNode }) => { const submit = (e: FormEvent) => { e.preventDefault(); if (ready) go(); }; return <Modal title={title} onClose={close}><form className="act" onSubmit={submit}>{children}<div className="row end"><Button kind="ghost" onClick={close}>Annuler</Button><Button type="submit" kind="main" disabled={!ready}>{label}</Button></div></form></Modal>; };
const Notes = ({ value, on, hint }: { value: string; on: (v: string) => void; hint: string }) => <Field label="Précisions (facultatif)"><textarea rows={2} value={value} onChange={e => on(e.target.value)} placeholder={hint} /></Field>;
const Joined = () => { const n = useApp(s => s.attachments.length); return n ? <p className="joined"><Paperclip size={14} />{n > 1 ? `Vos ${n} pièces jointes serviront de base.` : 'Votre pièce jointe servira de base.'}</p> : null; };
const Group = ({ label, children }: { label: string; children: ReactNode }) => <div className="field"><span>{label}</span>{children}</div>;

function Exam() {
  const { settings, attachments } = useApp(), q = settings.quick?.exam, [f, setF] = useState<ExamForm>({ topic: '', subject: q?.subject ?? '', level: q?.level ?? '', criteria: q?.criteria ?? ['A', 'B', 'C', 'D'], minutes: q?.minutes ?? 60, lang: q?.lang ?? 'fr', notes: '' }), up = (x: Partial<ExamForm>) => setF({ ...f, ...x }), maths = isMaths(f.subject);
  const flip = (c: Criterion) => up({ criteria: f.criteria.includes(c) ? f.criteria.filter(x => x !== c) : [...f.criteria, c].sort() });
  return <Form title="Créer un examen" label="Créer l’examen" ready={!!f.topic.trim()} go={() => { const { subject, level, criteria, minutes, lang } = f; if (hasKey()) remember({ exam: { subject: subject.trim(), level: level.trim(), criteria, minutes, lang } }); void launch(examPrompt(f, attachments.length), attachments); }}>
    <Field label="Chapitre ou thème"><input autoFocus data-focus value={f.topic} maxLength={200} onChange={e => up({ topic: e.target.value })} placeholder="Ex. Fonctions affines" /></Field>
    <div className="two"><Field label="Matière"><input list="matieres" value={f.subject} maxLength={60} onChange={e => up({ subject: e.target.value })} placeholder="Ex. Mathématiques" /></Field><Field label="Classe"><input list="classes" value={f.level} maxLength={40} onChange={e => up({ level: e.target.value })} placeholder="Ex. MYP 4" /></Field></div>
    <datalist id="matieres">{['Mathématiques', 'Sciences', 'Langue et littérature', 'Acquisition de langues', 'Individus et sociétés', 'Arts', 'Design', 'Éducation physique et à la santé'].map(x => <option key={x} value={x} />)}</datalist><datalist id="classes">{[1, 2, 3, 4, 5].map(x => <option key={x} value={`MYP ${x}`} />)}</datalist>
    <Group label="Critères MYP"><div className="crit">{(['A', 'B', 'C', 'D'] as const).map(c => <button key={c} type="button" aria-pressed={f.criteria.includes(c)} aria-label={`Critère ${c}`} onClick={() => flip(c)}><b>{c}</b>{maths && <small>{MATHS[c]}</small>}</button>)}</div><small>{f.criteria.length ? `${points(f.criteria)} points, 8 par critère.` : `Examen sans critère, sur ${points([])} points.`}</small></Group>
    <div className="two"><Group label="Durée, en minutes"><Segmented label="Durée" value={String(f.minutes)} onChange={v => up({ minutes: Number(v) })} options={[30, 60, 90, 120].map(n => ({ id: String(n), label: String(n), title: `${n} minutes` }))} /></Group><Group label="Langue"><Segmented label="Langue de l’examen" value={f.lang} onChange={lang => up({ lang })} options={[{ id: 'fr', label: 'Français' }, { id: 'en', label: 'Anglais' }]} /></Group></div>
    <Notes value={f.notes} on={notes => up({ notes })} hint="Ex. calculatrice autorisée, un exercice sur la monnaie locale" /><Joined /></Form>;
}
function Site() {
  const { settings, attachments } = useApp(), q = settings.quick?.site, [f, setF] = useState<SiteForm>({ name: settings.school, about: '', pages: q?.pages ?? 'one', style: q?.style ?? 'sobre', notes: '' }), up = (x: Partial<SiteForm>) => setF({ ...f, ...x });
  return <Form title="Créer un site" label="Créer le site" ready={!!f.about.trim()} go={() => { if (hasKey()) remember({ site: { pages: f.pages, style: f.style } }); void launch(sitePrompt(f, attachments.length), attachments); }}>
    <Field label="Que doit-il présenter ?"><textarea autoFocus data-focus rows={3} value={f.about} onChange={e => up({ about: e.target.value })} placeholder="Ex. notre école : accueil, programmes, inscriptions, contact" /></Field>
    <Field label="Nom du site (facultatif)"><input value={f.name} maxLength={80} onChange={e => up({ name: e.target.value })} /></Field>
    <div className="two"><Group label="Taille"><Segmented label="Taille" value={f.pages} onChange={pages => up({ pages })} options={[{ id: 'one', label: 'Une page' }, { id: 'many', label: 'Plusieurs' }]} /></Group><Group label="Style"><Segmented label="Style" value={f.style} onChange={style => up({ style })} options={[{ id: 'sobre', label: 'Sobre' }, { id: 'chaleureux', label: 'Chaleureux' }, { id: 'vif', label: 'Vif' }]} /></Group></div>
    <Joined /><p className="sub">Les informations manquantes seront marquées « À compléter ». Rien n’est mis en ligne sans votre accord.</p></Form>;
}
function Audio() {
  const file = async () => { const f = await pick(AUDIO); if (f) { close(); await importAudio(f); } };
  return <Modal title="Résumer un audio" onClose={close}><div className="acts pair"><button type="button" autoFocus data-focus onClick={() => void file()}><FileUp size={20} strokeWidth={1.7} /><b>Choisir un fichier</b><small>MP3, M4A, WAV, OGG</small></button><button type="button" onClick={() => set({ action: null, audio: { state: 'record', name: '' } })}><Mic size={20} strokeWidth={1.7} /><b>Enregistrer maintenant</b><small>Cours, réunion, idée</small></button></div><p className="sub">L’audio devient d’abord du texte. Seul ce texte est envoyé au modèle qui le résume.</p></Modal>;
}
function Fix({ name, atts }: { name: string; atts?: Attachment[] }) {
  const [mode, setM] = useState<'text' | 'copy'>('text'), [total, setT] = useState(20), [notes, setN] = useState(''), [key, setK] = useState<Attachment[]>([]), [busy, setB] = useState(false), scanned = atts?.[0]?.kind === 'image', cut = !!atts?.some(a => a.kind === 'text' && isCut(a.data));
  const addKey = async () => { const f = await pick(DOC); if (!f) return; setB(true); try { setK(await one(f, atts?.length ?? 0)); } catch (e) { fail(e); } finally { setB(false); } };
  return <Form title="Corriger un PDF" label={mode === 'copy' ? 'Corriger la copie' : 'Corriger le document'} ready={!!atts && !busy && total > 0} go={() => { const extra = mode === 'copy' ? key : []; void launch(fixPrompt({ name, mode, total, key: extra[0]?.name.replace(/, page \d+$/, ''), scanned: !!scanned, notes }), [...atts!, ...extra], true); }}>
    <div className="source">{atts ? <FileCheck size={18} /> : <i className="spin" />}<b>{name}</b>{atts && <Button small kind="ghost" onClick={() => set({ preview: atts[0] })}><Eye size={14} />Voir</Button>}<Button small kind="ghost" onClick={() => void pickPdf()}>Changer</Button></div>
    {scanned && <p className="sub">PDF scanné : {atts!.length > 1 ? `${atts!.length} pages sont jointes` : 'la page est jointe'} en image. Choisissez un modèle qui lit les images.</p>}{cut && <p className="msg bad">Ce document est trop long pour être lu en entier. Découpez-le, puis corrigez chaque partie.</p>}
    <Group label="Que faut-il corriger ?"><Segmented label="Que faut-il corriger ?" value={mode} onChange={setM} options={[{ id: 'text', label: 'Le document' }, { id: 'copy', label: 'Une copie d’élève' }]} /><small>{mode === 'text' ? 'Fautes, calculs, énoncés et barème. Vous recevez une version corrigée et la liste des changements.' : 'Chaque réponse est commentée et notée. La note reste une proposition, à valider par vous.'}</small></Group>
    {mode === 'copy' && <div className="two"><Field label="Note sur"><input type="number" min={1} max={200} value={total || ''} onChange={e => setT(Math.min(200, Math.max(0, Math.round(Number(e.target.value)))))} /></Field><Group label="Corrigé ou barème (facultatif)"><Button busy={busy} onClick={() => void (key.length ? setK([]) : addKey())}><Paperclip size={14} /><span className="cutname">{key.length ? `Retirer ${key[0].name}` : 'Joindre un fichier'}</span></Button></Group></div>}
    <Notes value={notes} on={setN} hint={mode === 'text' ? 'Ex. garder les tournures d’origine' : 'Ex. ne pas pénaliser l’orthographe'} /><p className="sub">Le fichier d’origine n’est jamais modifié.</p></Form>;
}
export function ActionDialog() { const a = useApp(s => s.action)!; return a.kind === 'pdf' ? <Fix key={a.name + !!a.atts} name={a.name} atts={a.atts} /> : a.kind === 'exam' ? <Exam /> : a.kind === 'site' ? <Site /> : <Audio />; }
