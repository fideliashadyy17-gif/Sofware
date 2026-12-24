/** Pièces jointes : images, fichiers, dossiers, capture d'écran, photo, audio. Rien n'est capté sans un clic. */
import { AppWindow, AudioLines, Camera, Crop, FileSpreadsheet, FileText, Folder, Image as Img, Mic, Monitor, Paperclip, RotateCcw, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { Attachment, CaptureSource } from '../shared/types';
import { importAudio, isAudio, mediaError, mediaFail } from './audio';
import { call, PHONE } from './bridge';
import { attempt, fail, get, set, toast, useApp } from './store';
import { pdfImages, PdfView } from './pdfview';
import { Button, Icon, Modal, Pop, Segmented, toBase64 } from './ui';

const MAX = 12, SKIP = /^(node_modules|\.git|dist|build|out|\.next|\.nuxt|\.svelte-kit|\.venv|venv|__pycache__|\.cache|coverage|\.turbo|target|\.vercel|\$recycle\.bin)$/i, SECRET = /^(\.env(\..*)?|.*\.(pem|key|pfx|p12|kdbx)|id_(rsa|ed25519|ecdsa).*|\.npmrc|\.netrc|credentials.*)$/i;
/** PDF d'origine, gardé seulement pour l'aperçu avant l'envoi. */
const pdfs = new WeakMap<Attachment, string>();
const add = (...a: Attachment[]) => set(s => { const l = [...s.attachments, ...a]; if (l.length > MAX) toast(`${MAX} pièces jointes au maximum.`, 'error'); return { attachments: l.slice(0, MAX) }; });
async function image(f: Blob, name: string, from?: Attachment['from']): Promise<Attachment> {
  const b = await createImageBitmap(f).catch(() => { throw new Error(`« ${name} » n’est pas une image lisible.`); }), k = Math.min(1, 1568 / Math.max(b.width, b.height)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(b.width * k)); c.height = Math.max(1, Math.round(b.height * k));
  const x = c.getContext('2d')!, png = f.type === 'image/png' && b.width * b.height * k * k < 900_000; if (!png) { x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); } x.drawImage(b, 0, 0, c.width, c.height); b.close(); const mime = png ? 'image/png' : 'image/jpeg'; return { name, kind: 'image', mime, data: c.toDataURL(mime, 0.88).split(',')[1], ...(from ? { from } : {}) };
}
/** Garde une copie dans la bibliothèque, par morceaux. Un échec n'empêche jamais de joindre le fichier. */
export async function store(f: Blob, name: string): Promise<string | undefined> {
  try { let t: string | null = null; const S = 6_000_000; for (let at = 0; ; at += S) { const end = at + S >= f.size; t = await call('library.put', t, name, await toBase64(f.slice(at, at + S)), end); if (end) return `b:${t}`; } } catch (e: any) { toast(`« ${name} » est joint, mais n’a pas pu être gardé dans la bibliothèque.`, 'error', e?.message); return; }
}
export const joinAgain = (a: Attachment) => add(a);
/** Lit un fichier et le garde dans la bibliothèque. `from` : il en vient déjà. */
export async function one(f: File, held = get().attachments.length, from?: string): Promise<Attachment[]> { const l = await read(f, held), lib = from ?? (await store(f, f.name)); if (lib) for (const a of l) a.lib = lib; return l; }
async function read(f: File, held: number): Promise<Attachment[]> {
  if (f.size > 25_000_000) throw new Error(`« ${f.name} » dépasse 25 Mo.`); if (/^image\/(png|jpeg|webp|gif|bmp|avif)$/.test(f.type) || (!f.type && /\.(jpe?g|png|webp)$/i.test(f.name))) return [await image(f, f.name)];
  if (/\.(heic|heif)$/i.test(f.name)) throw new Error(`« ${f.name} » est au format HEIC de l’iPhone. Convertissez-le en JPG, puis réessayez.`);
  const raw = await toBase64(f), a = await call('attachment.read', f.name, raw);
  if (a.scanned) {
    // PDF scanné : il ne contient que des photos de pages. On les joint comme images.
    const room = Math.max(1, Math.min(8, MAX - held)), { pages, total } = await pdfImages(raw, room); toast(`« ${f.name} » est un PDF scanné.`, 'info', `${pages.length} page${pages.length > 1 ? 's' : ''} sur ${total} jointe${pages.length > 1 ? 's' : ''} en image. Choisissez un modèle qui lit les images.`);
    return pages.map((data, i) => ({ name: `${f.name}, page ${i + 1}`, kind: 'image', mime: 'image/jpeg', data }));
  }
  if (/\.pdf$/i.test(f.name)) pdfs.set(a, raw); return [a];
}
export async function attach(files: Iterable<File>, from?: string) {
  const l = [...files], audio = l.filter(isAudio); let skipped = 0;
  for (const f of l) { if (isAudio(f)) continue; if (get().attachments.length >= MAX) { skipped++; continue; } try { add(...(await one(f, undefined, from))); } catch (e) { fail(e); } }
  if (skipped) toast(`${MAX} pièces jointes au maximum.`, 'error', `${skipped} fichier${skipped > 1 ? 's' : ''} non ajouté${skipped > 1 ? 's' : ''}.`);
  if (audio[0]) { if (get().audio) return toast('Terminez d’abord avec l’audio ouvert.', 'error'); if (audio.length > 1) toast('Un seul audio à la fois.', 'info', `« ${audio[0].name} » est ouvert.`); if (!from) void store(audio[0], audio[0].name); await importAudio(audio[0]); }
}
type Entry = { path: string; file: File };
/** Un dossier devient une seule pièce jointe : la liste des fichiers, puis le contenu lisible, dans une limite raisonnable. */
export async function attachFolder(name: string, list: Entry[]) {
  const all = list.filter(e => !e.path.split('/').slice(0, -1).some(x => SKIP.test(x))).sort((a, b) => a.path.localeCompare(b.path)), ok = all.filter(e => !SECRET.test(e.file.name)); if (!ok.length) return toast('Ce dossier ne contient aucun fichier à joindre.', 'error'); if (get().attachments.length >= MAX) return toast(`${MAX} pièces jointes au maximum.`, 'error');
  let out = `Dossier « ${name} », ${ok.length} fichier${ok.length > 1 ? 's' : ''}\n` + ok.slice(0, 400).map(e => `- ${e.path}`).join('\n') + (ok.length > 400 ? `\n… et ${ok.length - 400} autres` : ''), read = 0; const left: string[] = []; set({ reading: `Lecture du dossier « ${name} »` });
  try { for (const { path, file } of ok) { if (out.length > 72_000 || read >= 80) { left.push(path); continue; } if (file.size > 8_000_000 || /^(image|audio|video)\//.test(file.type) || /\.(zip|rar|7z|exe|dll|iso|bin|db|ttf|woff2?)$/i.test(file.name)) { left.push(path); continue; } try { const a = await call('attachment.read', file.name, await toBase64(file)); if (a.scanned || !a.data.trim()) { left.push(path); continue; } const room = 76_000 - out.length, t = a.data.length > room ? a.data.slice(0, Math.max(0, room)) + '\n[… suite non jointe]' : a.data; out += `\n\n===== ${path} =====\n${t}`; read++; } catch { left.push(path); } } } finally { set({ reading: null }); }
  if (left.length) out += `\n\nContenu non joint : ${left.slice(0, 100).join(', ')}${left.length > 100 ? '…' : ''}`; add({ name, kind: 'text', mime: 'text/plain', data: out, from: 'folder' });
  const secret = all.length - ok.length; toast(`Dossier joint : ${read} fichier${read > 1 ? 's' : ''} lu${read > 1 ? 's' : ''} sur ${ok.length}.`, 'ok', [left.length ? 'Les autres sont seulement nommés.' : '', secret ? `${secret} fichier${secret > 1 ? 's' : ''} confidentiel${secret > 1 ? 's' : ''} laissé${secret > 1 ? 's' : ''} de côté.` : ''].filter(Boolean).join(' ') || undefined);
}
/** Glisser-déposer : fichiers et dossiers mélangés. À appeler pendant l'événement. */
export function dropped(d: DataTransfer) {
  const entries = [...d.items].map(i => i.webkitGetAsEntry?.()).filter((e): e is FileSystemEntry => !!e), dirs = entries.filter(e => e.isDirectory) as FileSystemDirectoryEntry[]; if (!dirs.length) return void attach([...d.files]);
  const file = (e: FileSystemFileEntry) => new Promise<File>((r, j) => e.file(r, j)), read = (r: FileSystemDirectoryReader) => new Promise<FileSystemEntry[]>((o, j) => r.readEntries(o, j));
  const walk = async (e: FileSystemDirectoryEntry, pre: string, out: Entry[]) => { const r = e.createReader(); for (let l; (l = await read(r)).length && out.length < 5000;) for (const x of l) { if (x.isDirectory) { if (!SKIP.test(x.name)) await walk(x as FileSystemDirectoryEntry, `${pre}${x.name}/`, out); } else out.push({ path: pre + x.name, file: await file(x as FileSystemFileEntry) }); } return out; };
  void attempt(async () => { const f = await Promise.all(entries.filter(e => e.isFile).map(e => file(e as FileSystemFileEntry))); if (f.length) await attach(f); for (const x of dirs) await attachFolder(x.name, await walk(x, '', [])); });
}

const DOCS = '.pdf,.docx,.xlsx,.xlsm,.pptx,.csv,.txt,.md,.json,.html,.css,.js,.ts,.py,.xml,.yml';
/** Dans la mini-fenêtre : un seul choix, sans menu. */
export function AttachFile() { const i = useRef<HTMLInputElement>(null); return <><input ref={i} type="file" multiple hidden accept={'image/*,audio/*,' + DOCS} onChange={e => { void attach([...e.target.files!]); e.target.value = ''; }} /><Icon label="Joindre une image ou un fichier" onClick={() => i.current!.click()}><Paperclip size={18} /></Icon></>; }
export function AttachMenu() {
  const inp = useRef<HTMLInputElement>(null), dir = useRef<HTMLInputElement>(null), pick = (accept: string) => { const i = inp.current!; i.accept = accept; i.click(); };
  const L: { I: typeof Img; t: string; s?: string; go: () => void; pc?: boolean }[] = [
    { I: Img, t: 'Image', s: 'JPG, PNG, WebP', go: () => pick('image/jpeg,image/png,image/webp,image/gif,image/bmp,.jpg,.jpeg,.png,.webp') }, { I: FileText, t: 'Fichier', s: 'PDF, Word, Excel', go: () => pick(DOCS + ',*') }, { I: Folder, t: 'Dossier', go: () => dir.current!.click(), pc: true },
    { I: Monitor, t: 'Capture d’écran', go: () => set({ capture: 'screen' }), pc: true }, { I: Camera, t: 'Photo', s: 'avec la caméra', go: () => set({ capture: 'camera' }) },
    { I: Mic, t: 'Enregistrer un audio', go: () => set({ audio: { state: 'record', name: '' } }) }, { I: AudioLines, t: 'Importer un audio', go: () => pick('audio/*,.mp3,.m4a,.wav,.ogg,.opus,.flac') },
  ];
  return <><input ref={inp} type="file" multiple hidden onChange={e => { void attach([...e.target.files!]); e.target.value = ''; }} /><input ref={dir} type="file" hidden {...({ webkitdirectory: '' } as any)} onChange={e => { const l = [...e.target.files!]; e.target.value = ''; if (l.length) void attachFolder(l[0].webkitRelativePath.split('/')[0], l.map(file => ({ path: file.webkitRelativePath.split('/').slice(1).join('/'), file }))); }} />
    <Pop className="up attach" button={({ open, toggle }) => <Icon label="Joindre" aria-expanded={open} onClick={toggle}><Paperclip size={18} /></Icon>}>{close => <>{L.filter(x => !PHONE || !x.pc).map(({ I, t, s, go }) => <button key={t} type="button" className={I === Mic ? 'opt cut' : 'opt'} onClick={() => { close(); go(); }}><I size={16} /><span>{t}{s && <small>{s}</small>}</span></button>)}</>}</Pop></>;
}

const iconOf = (a: Attachment) => (a.from === 'folder' ? Folder : a.from === 'audio' ? AudioLines : /\.(xlsx|xlsm|csv)$/i.test(a.name) ? FileSpreadsheet : FileText);
/** Pièces jointes avant l'envoi : un clic ouvre l'aperçu, la croix retire. */
export function Attachments() {
  const { attachments: l, reading } = useApp(); if (!l.length && !reading) return null;
  return <div className="atts">{l.map((a, i) => { const I = iconOf(a); return <span key={i} className={`att ${a.kind}`}><button type="button" className="see" title="Voir avant l’envoi" onClick={() => set({ preview: a })}>{a.kind === 'image' ? <img src={`data:${a.mime};base64,${a.data}`} alt="" /> : <I size={16} />}<span>{a.name}</span></button><button type="button" aria-label={`Retirer ${a.name}`} onClick={() => set(s => ({ attachments: s.attachments.filter(x => x !== a) }))}><X size={14} /></button></span>; })}{reading && <span className="att"><i className="spin" /><span>{reading}</span></span>}</div>;
}
/** Tableur : une vraie grille, feuille par feuille, plutôt qu'un texte brut. */
function Sheets({ text }: { text: string }) {
  const all = text.split('\n'), l = all.slice(0, 400);
  return <div className="xls"><table><tbody>{l.map((r, i) => /^— .* —$/.test(r) ? <tr key={i}><th colSpan={99}>{r.slice(2, -2)}</th></tr> : r && <tr key={i}>{r.split('\t').map((c, k) => <td key={k}>{c}</td>)}</tr>)}</tbody></table>{all.length > l.length && <p className="sub">{all.length - l.length} lignes de plus seront lues par l’agent.</p>}</div>;
}
export function PreviewDialog() {
  const a = useApp(s => s.preview)!, pending = useApp(s => s.attachments.includes(a)), raw = pdfs.get(a), [tab, setT] = useState<'pages' | 'text'>(raw ? 'pages' : 'text'), close = () => set({ preview: null });
  return <Modal wide title={a.name} onClose={close}><div className="seeing">{raw && <Segmented label="Affichage" value={tab} onChange={setT} options={[{ id: 'pages', label: 'Pages' }, { id: 'text', label: 'Texte lu par l’agent' }]} />}
    {a.kind === 'image' ? <div className="seeimg"><img src={`data:${a.mime};base64,${a.data}`} alt={a.name} /></div> : tab === 'pages' && raw ? <div className="docview"><PdfView data={raw} /></div> : /\.xls[xm]$/i.test(a.name) ? <Sheets text={a.data} /> : <pre className="seetext">{a.data}</pre>}
    <footer><small>{a.kind === 'image' ? 'Cette image sera envoyée telle quelle.' : `${a.data.length.toLocaleString('fr-FR')} caractères seront lus par l’agent.`}</small><span className="sp" />{pending && <Button kind="ghost" onClick={() => { set(s => ({ attachments: s.attachments.filter(x => x !== a) })); close(); }}>Retirer</Button>}<Button kind="main" onClick={close}>Fermer</Button></footer></div></Modal>;
}

/** Choix d'un écran ou d'une fenêtre, puis recadrage. */
export function ScreenDialog() {
  const [l, setL] = useState<CaptureSource[] | null>(null), [img, setI] = useState<{ url: string; name: string } | null>(null), [busy, setB] = useState(''), [box, setX] = useState<{ x: number; y: number; w: number; h: number } | null>(null), from = useRef<{ x: number; y: number }>(undefined), im = useRef<HTMLImageElement>(null), close = () => set({ capture: null });
  const load = () => { setL(null); void call('capture.list').then(setL, e => { fail(e); close(); }); }; useEffect(load, []);
  const take = async (s: CaptureSource) => { setB(s.id); const d = await attempt(() => call('capture.take', s.id)); setB(''); if (d) { setX(null); setI({ url: `data:image/png;base64,${d}`, name: s.name }); } else load(); };
  const at = (e: React.PointerEvent) => { const r = im.current!.getBoundingClientRect(); return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) }; };
  const use = async () => { const i = im.current!, b = box && box.w > 0.01 && box.h > 0.01 ? box : { x: 0, y: 0, w: 1, h: 1 }, c = document.createElement('canvas'); c.width = Math.max(1, Math.round(i.naturalWidth * b.w)); c.height = Math.max(1, Math.round(i.naturalHeight * b.h)); c.getContext('2d')!.drawImage(i, -i.naturalWidth * b.x, -i.naturalHeight * b.y); await attempt(async () => { const f = await new Promise<Blob>((r, j) => c.toBlob(x => (x ? r(x) : j(new Error('Capture illisible.'))), 'image/png')); const name = `Capture, ${img!.name}`.slice(0, 60), a = await image(f, name, 'screen'); a.lib = await store(f, `${name}.png`); add(a); close(); }); };
  return <Modal wide title={img ? 'Recadrer la capture' : 'Que voulez-vous capturer ?'} onClose={close}><div className="shoot">
    {img ? <><div className="crop"><div className="cropin" onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); from.current = at(e); setX(null); }} onPointerMove={e => { const a = from.current; if (!a) return; const b = at(e); setX({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) }); }} onPointerUp={() => { from.current = undefined; }}><img ref={im} src={img.url} alt="Capture" draggable={false} />{box && <i style={{ left: `${box.x * 100}%`, top: `${box.y * 100}%`, width: `${box.w * 100}%`, height: `${box.h * 100}%` }} />}</div></div>
      <footer><small><Crop size={14} /> Tracez un cadre pour ne garder qu’une partie.</small><span className="sp" /><Button kind="ghost" onClick={() => { setI(null); load(); }}><RotateCcw size={14} />Autre capture</Button><Button kind="main" onClick={() => void use()}>{box && box.w > 0.01 ? 'Joindre cette partie' : 'Joindre'}</Button></footer></>
    : !l ? <p className="sub"><i className="spin" /> Recherche des fenêtres ouvertes</p> : <><div className="sources">{l.map(s => <button key={s.id} type="button" disabled={!!busy} onClick={() => void take(s)}><img src={s.thumb} alt="" /><span>{s.kind === 'screen' ? <Monitor size={16} /> : <AppWindow size={16} />}{s.name}</span></button>)}{!l.length && <p className="sub">Aucun écran disponible.</p>}</div><footer><small>Agent MKDD s’efface le temps d’une capture d’écran. L’agent ne peut pas la déclencher lui-même.</small></footer></>}
  </div></Modal>;
}
export function CameraDialog() {
  const video = useRef<HTMLVideoElement>(null), stream = useRef<MediaStream>(undefined), [devs, setD] = useState<MediaDeviceInfo[]>([]), [dev, setV] = useState(''), [photo, setP] = useState<{ url: string; blob: Blob } | null>(null), [ready, setR] = useState(false), close = () => set({ capture: null });
  useEffect(() => { let on = true; setR(false); navigator.mediaDevices.getUserMedia({ video: { ...(dev ? { deviceId: { exact: dev } } : PHONE ? { facingMode: 'environment' } : {}), width: { ideal: 1920 }, height: { ideal: 1080 } } }).then(async s => { if (!on) return s.getTracks().forEach(t => t.stop()); stream.current = s; video.current!.srcObject = s; await video.current!.play().catch(() => {}); setR(true); setD((await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput')); }, async e => { if (!on) return; close(); mediaFail(await mediaError(e, 'camera')); }); return () => { on = false; stream.current?.getTracks().forEach(t => t.stop()); stream.current = undefined; }; }, [dev]);
  useEffect(() => () => { if (photo) URL.revokeObjectURL(photo.url); }, [photo]);
  const snap = () => { const v = video.current!, c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight; c.getContext('2d')!.drawImage(v, 0, 0); c.toBlob(b => b && setP({ blob: b, url: URL.createObjectURL(b) }), 'image/jpeg', 0.92); };
  return <Modal wide title="Prendre une photo" onClose={close}><div className="shoot"><div className="cam"><video ref={video} muted playsInline hidden={!!photo} />{photo && <img src={photo.url} alt="Photo prise" />}{!ready && <p className="sub"><i className="spin" /> Ouverture de la caméra</p>}</div>
    <footer>{devs.length > 1 && !photo ? <select aria-label="Caméra" value={dev} onChange={e => setV(e.target.value)}><option value="">Caméra par défaut</option>{devs.map((d, i) => <option key={d.deviceId} value={d.deviceId}>{d.label || `Caméra ${i + 1}`}</option>)}</select> : <small>La caméra s’éteint dès que cette fenêtre se ferme.</small>}<span className="sp" />{photo ? <><Button kind="ghost" onClick={() => setP(null)}><RotateCcw size={14} />Reprendre</Button><Button kind="main" onClick={() => void attempt(async () => { const name = `Photo du ${new Date().toLocaleString('fr-FR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}`, a = await image(photo.blob, name, 'camera'); a.lib = await store(photo.blob, `${name.replace(':', 'h')}.jpg`); add(a); close(); })}>Joindre</Button></> : <Button kind="main" disabled={!ready} onClick={snap}><Camera size={16} />Prendre la photo</Button>}</footer></div></Modal>;
}
