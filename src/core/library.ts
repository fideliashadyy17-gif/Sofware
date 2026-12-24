import { createHash } from 'node:crypto';
import { existsSync, promises as fs } from 'node:fs';
import path from 'node:path';
import { kindOf, type LibItem } from '../shared/library';
import type { Attachment, Session } from '../shared/types';
import { isSensitive } from './permissions';
import type { Studio } from './studio';
import { resolveIn } from './tools';
import { IGNORED, readJson, StudioError, uid, writeAtomic } from './util';

const STEP = 6_000_000, RUN = /\.(exe|msi|bat|cmd|com|scr|ps1|vbs|vbe|jse|wsf|wsh|hta|lnk|reg|pif|jar|cpl|msc|url|js)$/i;
const clean = (n: string) => (path.basename(n.replace(/\\/g, '/')).replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ').replace(/^\.+|[. ]+$/g, '').trim() || 'Fichier').slice(-120);

/**
 * Tout ce qui a été ajouté ou créé, au même endroit. Rien n'est déplacé : les fichiers des projets et les documents restent où ils sont.
 * Seuls les fichiers joints ont une copie ici, un dossier par fichier, nommé d'après son contenu : le même fichier n'est jamais gardé deux fois.
 */
export class LibraryStore {
  private open = new Map<string, { file: string; name: string; h: ReturnType<typeof createHash>; at: number }>(); private seen = new Map<string, { at: number; l: { id: string; a: Attachment; ts: number }[] }>();
  constructor(private s: Studio) {}
  dir = (...a: string[]) => this.s.store.p('bibliotheque', ...a);
  private hidden = async () => new Set((await readJson<string[]>(this.dir('masques.json')).catch(() => undefined)) ?? []);

  /** Reçoit un fichier par morceaux. Le dernier renvoie son identifiant. */
  async put(token: string | null, name: string, base64: string, end: boolean): Promise<string> {
    let o = token ? this.open.get(token) : undefined; if (token && !o) throw new StudioError('file', 'Envoi interrompu.');
    if (!o) { for (const [k, v] of this.open) if (Date.now() - v.at > 600_000) { this.open.delete(k); await fs.rm(v.file, { force: true }); } token = uid('t'); await fs.mkdir(this.dir(), { recursive: true }); o = { file: this.dir(`${token}.partiel`), name: clean(name), h: createHash('sha256'), at: 0 }; this.open.set(token, o); }
    const b = Buffer.from(base64, 'base64'); o.at = Date.now(); o.h.update(b); await fs.appendFile(o.file, b); if (!end) return token!;
    this.open.delete(token!); const id = 'b' + o.h.digest('hex').slice(0, 24), d = this.dir(id);
    if (await this.own(id)) { await fs.rm(o.file, { force: true }); const f = (await this.own(id))!; await fs.utimes(f, new Date(), new Date()).catch(() => {}); return id; }
    await fs.mkdir(d, { recursive: true }); await fs.rename(o.file, path.join(d, o.name)); this.s.emit('library', {}); return id;
  }
  /** Pour la sauvegarde : les fichiers gardés ici, sans les plus lourds. */
  async kept(max: number, total: number) { const out: { id: string; file: string }[] = []; for (const id of await fs.readdir(this.dir()).catch(() => [])) { const f = await this.own(id), n = f ? (await fs.stat(f)).size : 0; if (f && n <= max && (total -= n) >= 0) out.push({ id, file: f }); } return out; }
  async restore(id: string, name: string, b: Uint8Array) { if (!/^b[a-f0-9]{24}$/.test(id) || (await this.own(id)) || !createHash('sha256').update(b).digest('hex').startsWith(id.slice(1))) return false; await writeAtomic(this.dir(id, clean(name)), Buffer.from(b)); return true; }
  private async own(id: string) { if (!/^b[a-f0-9]{24}$/.test(id)) return; const n = (await fs.readdir(this.dir(id)).catch(() => []))[0]; return n && this.dir(id, n); }

  /** Pièces jointes des anciennes discussions, d'avant la bibliothèque. Relues seulement si la discussion a changé. */
  private async old(id: string, at: number) {
    const hit = this.seen.get(id); if (hit?.at === at) return hit.l;
    const x = await readJson<Session>(this.s.store.p('sessions', id + '.json')).catch(() => undefined), l = (x?.items ?? []).flatMap(i => (i.type === 'user' ? (i.attachments ?? []).flatMap((a, n) => (a.lib || a.from === 'folder' ? [] : [{ id: `s:${id}:${i.id}:${n}`, a, ts: i.ts }])) : []));
    // On ne garde en mémoire que la description, pas le contenu.
    this.seen.set(id, { at, l: l.map(e => ({ ...e, a: { ...e.a, data: String(e.a.kind === 'image' ? Math.round(e.a.data.length * 0.75) : e.a.data.length) } })) }); return this.seen.get(id)!.l;
  }

  async list(): Promise<{ items: LibItem[]; more: boolean }> {
    const s = this.s, out: LibItem[] = [], cfg = s.store.config, hide = await this.hidden(), made = new Set<string>(); let more = false;
    for (const id of await fs.readdir(this.dir()).catch(() => [])) { const f = await this.own(id); if (!f) continue; const st = await fs.stat(f).catch(() => undefined); if (st) out.push({ id: `b:${id}`, name: path.basename(f), kind: kindOf(f), from: 'joint', at: st.mtimeMs, size: st.size }); }
    for (const m of await s.store.listSessions()) for (const { id, a, ts } of await this.old(m.id, m.updatedAt)) if (!hide.has(id)) out.push({ id, name: a.name, kind: a.kind === 'image' ? 'image' : 'document', from: 'discussion', where: m.title, at: ts, size: Number(a.data), text: a.kind === 'text' });
    for (const p of cfg.projects) {
      for (const d of await s.docs.list(p.id).catch(() => [])) { const files = d.versions.flatMap(v => v.files); for (const f of files) made.add(path.resolve(f).toLowerCase()); out.push({ id: `d:${d.id}`, name: d.title, kind: 'document', from: 'créé', where: p.name, at: d.updatedAt, ...(files.length ? {} : { bare: true }) }); }
      let n = 0; const root = path.resolve(p.path), nested = new Set(cfg.projects.filter(q => q !== p).map(q => path.resolve(q.path).toLowerCase()));
      const walk = async (dir: string, deep: number): Promise<void> => { for (const e of await fs.readdir(dir, { withFileTypes: true }).catch(() => [])) { const f = path.join(dir, e.name); if (e.name.startsWith('.') || e.name.startsWith('~$') || isSensitive(f)) continue; if (e.isDirectory()) { if (deep < 10 && !IGNORED.has(e.name) && !nested.has(f.toLowerCase())) await walk(f, deep + 1); continue; } if (!e.isFile() || made.has(f.toLowerCase())) continue; if (++n > 3000) { more = true; return; } const st = await fs.stat(f).catch(() => undefined); if (st) out.push({ id: `p:${p.id}:${path.relative(root, f).split(path.sep).join('/')}`, name: e.name, kind: kindOf(e.name), from: 'projet', where: p.name, at: st.mtimeMs, size: st.size }); } };
      await walk(root, 0);
    }
    return { items: out.sort((a, b) => b.at - a.at), more };
  }

  /** Fichier réel d'un élément. Pour un document créé : sa version élève la plus récente, en PDF si possible. */
  private async file(id: string): Promise<string> {
    const [k, a, ...r] = id.split(':'); let f: string | undefined;
    if (k === 'b') f = await this.own(a);
    else if (k === 'p') { const x = await resolveIn(this.s.project(a).path, r.join(':')); if (!x.isIn || x.rel === '.' || isSensitive(x.abs)) throw new StudioError('file', 'Ce fichier est en dehors du projet.'); f = x.abs; }
    else if (k === 'd') { const l = (await this.s.docs.meta(a)).versions.flatMap(v => v.files).filter(existsSync), n = (await this.s.docs.meta(a)).versions.at(-1)?.files.filter(existsSync) ?? []; f = n.find(x => x.endsWith('.pdf')) ?? n[0] ?? l.at(-1); }
    if (!f || !existsSync(f)) throw new StudioError('file', 'Ce fichier a été déplacé ou supprimé.'); return f;
  }
  /** Pièce jointe d'une ancienne discussion. */
  async joined(id: string): Promise<Attachment> { const [k, sid, item, n] = id.split(':'), x = k === 's' ? await this.s.store.session(sid) : undefined, i = x?.items.find(y => y.id === item), a = i?.type === 'user' ? i.attachments?.[Number(n)] : undefined; if (!a) throw new StudioError('file', 'Cette pièce jointe n’existe plus.'); return a; }
  /** Lit un fichier par morceaux, pour le joindre de nouveau ou l'afficher. */
  async read(id: string, at: number) { const f = await this.file(id), h = await fs.open(f, 'r'); try { const { size } = await h.stat(), b = Buffer.alloc(Math.max(0, Math.min(STEP, size - at))), { bytesRead } = await h.read(b, 0, b.length, at); return { name: path.basename(f), size, data: b.subarray(0, bytesRead).toString('base64') }; } finally { await h.close(); } }
  /** Un programme n'est jamais lancé d'ici : son dossier s'ouvre. */
  async show(id: string, folder = false) { const f = await this.file(id); if (folder || RUN.test(f)) this.s.host.showInFolder(f); else await this.s.host.openPath(f); }
  /** Les fichiers vont à la corbeille de Windows. Appelé seulement après la confirmation de l'utilisateur. */
  async remove(id: string) {
    const s = this.s, [k, a] = id.split(':'); if (s.agent.running().length && k !== 's' && k !== 'b') throw new StudioError('busy', 'Une tâche est en cours.', 'Attendez la fin ou arrêtez-la, puis supprimez.');
    if (k === 's') { const h = await this.hidden(); h.add(id); await writeAtomic(this.dir('masques.json'), JSON.stringify([...h])); }
    else if (k === 'b') { await s.host.trash(await this.file(id)); await fs.rm(this.dir(a), { recursive: true, force: true }); }
    else if (k === 'd') { const m = await s.docs.meta(a); for (const f of new Set(m.versions.flatMap(v => v.files))) if (existsSync(f)) await s.host.trash(f); await s.docs.remove(a); s.touched(m.projectId); }
    else if (k === 'p') { const f = await this.file(id); await s.host.trash(f); s.touched(a); }
    else throw new StudioError('file', 'Élément inconnu.');
    void s.journal.add({ kind: 'fichier', text: `Bibliothèque : ${k === 's' ? 'élément retiré de la liste' : 'élément supprimé'}`, result: 'ok' });
  }
}
