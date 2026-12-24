import { existsSync, promises as fs } from 'node:fs';
import path from 'node:path';
import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate';
import type { BackupInfo, DocMeta, DocSpec, Project, RestoreResult, Session } from '../shared/types';
import { renamed, SCHEMA, type Config } from './store';
import type { Studio } from './studio';
import { inside, readJson, realish, sha, StudioError, uid, writeAtomic } from './util';

/** Seules ces entrées sont lues. Tout autre fichier du ZIP est ignoré. */
const OK = /^(config\.json|sessions\.json|usage\.jsonl|banque\.json|sauvegarde\.json|sessions\/[a-z0-9]+\.json|documents\/d[a-f0-9]+\/(meta|draft|v\d+)\.json|banque\/[a-f0-9]{40,64}\.(png|jpg)|bibliotheque\/b[a-f0-9]{24}\/[^/\\:*?"<>|]+|fichiers\/d[a-f0-9]+\/[^/\\\\:*?"<>|]+\.(pdf|docx)|images\/d[a-f0-9]+\/[a-f0-9]{64}\.(png|jpg|jpeg|gif|webp))$/;
const MAX = 1_500_000_000;
type Files = Record<string, Uint8Array>;
/** Masque les clés dans chaque texte, sans toucher à la structure. */
const scrub = (v: any, f: (s: string) => string): any => (typeof v === 'string' ? f(v) : Array.isArray(v) ? v.map(x => scrub(x, f)) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, scrub(x, f)])) : v);
const images = (s: DocSpec) => [...new Set((s.sections ?? []).flatMap(x => x.blocks ?? []).flatMap(b => (b.type === 'image' && typeof b.path === 'string' ? [b.path] : [])))];

export class Backup {
  private opened = new Map<string, { file: string; z: Files }>();
  constructor(private s: Studio) {}

  /** Réunit discussions, documents (avec leurs PDF et Word) et banque. Aucune clé, aucune autorisation. */
  private async pack(library = true): Promise<Buffer> {
    const s = this.s, z: Zippable = {}, red = (t: string) => s.vault.redact(t), json = (n: string, v: unknown) => { z[n] = strToU8(JSON.stringify(scrub(v, red))); }, raw = async (n: string, f: string) => { const b = await fs.readFile(f).catch(() => undefined); if (b) z[n] = [new Uint8Array(b), { level: /\.(json|jsonl)$/.test(n) ? 6 : 0 }]; };
    await s.store.flushAll(); const c = s.store.config; json('sauvegarde.json', { format: 2, version: s.host.version, date: Date.now() });
    json('config.json', { schema: c.schema, settings: c.settings, projects: c.projects, providers: c.providers });
    for (const m of await s.store.listSessions()) { const x = await readJson<Session>(s.store.p('sessions', m.id + '.json')).catch(() => undefined); if (x) json(`sessions/${m.id}.json`, x); }
    for (const id of await fs.readdir(s.store.p('documents')).catch(() => [])) {
      const m = await readJson<DocMeta>(s.store.p('documents', id, 'meta.json')).catch(() => undefined); if (!m || !/^d[a-f0-9]+$/.test(id)) continue; const root = c.projects.find(p => p.id === m.projectId)?.path, real = root && existsSync(root) ? await realish(root) : undefined, pics = new Map<string, string>();
      for (const f of await fs.readdir(s.store.p('documents', id))) if (/^(draft|v\d+)\.json$/.test(f)) { const x = await readJson<DocSpec>(s.store.p('documents', id, f)).catch(() => undefined); if (!x) continue; json(`documents/${id}/${f}`, x); if (real) for (const p of images(x)) if (!pics.has(p)) { const a = await realish(path.resolve(real, p)), e = path.extname(p).toLowerCase(); if (!inside(real, a) || !/^\.(png|jpe?g|gif|webp)$/.test(e)) continue; pics.set(p, `images/${id}/${sha(p)}${e}`); await raw(pics.get(p)!, a); } }
      const files: Record<string, string> = {}; for (const f of m.versions.flatMap(v => v.files)) { if (!/\.(pdf|docx)$/i.test(f)) continue; const n = `fichiers/${id}/${path.basename(f)}`; await raw(n, f); if (z[n]) files[path.basename(f)] = n; }
      json(`documents/${id}/meta.json`, { ...m, sauvegarde: { images: Object.fromEntries(pics) } });
    }
    json('banque.json', { v: 1, items: await s.bank.list() }); for (const f of await fs.readdir(s.bank.images()).catch(() => [])) await raw(`banque/${f}`, path.join(s.bank.images(), f));
    // Fichiers joints : sans ceux de plus de 25 Mo, ni un texte qui contiendrait une clé.
    if (library) for (const { id, file } of await s.library.kept(25e6, 400e6)) { const b = await fs.readFile(file).catch(() => undefined); if (!b) continue; const t = b.toString('latin1'); if (red(t) === t) z[`bibliotheque/${id}/${path.basename(file)}`] = [new Uint8Array(b), { level: 0 }]; }
    const u = await fs.readFile(s.store.p('usage.jsonl'), 'utf8').catch(() => ''); if (u) z['usage.jsonl'] = strToU8(u);
    z['LISEZ-MOI.txt'] = strToU8('Sauvegarde Agent MKDD : discussions, documents et banque de questions.\nLes clés API ne sont pas incluses. Après une restauration, ajoutez-les dans Réglages › Modèles.\nPour restaurer : Réglages › Données et mises à jour › Restaurer.');
    // Historique : conservé dans le fichier, sauf une copie de fichier qui contiendrait une clé.
    const walk = async (d: string) => { for (const e of await fs.readdir(d, { withFileTypes: true }).catch(() => [])) { const p = path.join(d, e.name); if (e.isDirectory()) { await walk(p); continue; } const b = await fs.readFile(p).catch(() => undefined), t = b?.toString('latin1'); if (b && red(t!) === t) z[path.relative(s.dir, p).split(path.sep).join('/')] = new Uint8Array(b); } }; await walk(s.store.p('sauvegardes'));
    const j = await fs.readFile(s.store.p('journal.jsonl'), 'utf8').catch(() => ''); if (j) z['journal.jsonl'] = strToU8(red(j));
    return Buffer.from(zipSync(z, { level: 6 }));
  }
  async save() { const f = await this.s.host.saveAs(`agent-mkdd-sauvegarde-${new Date().toLocaleDateString('sv')}.zip`); if (!f) return null; await writeAtomic(f, await this.pack()); if (this.s.host.saved && !(await this.s.host.saved(f))) return null; return f; }

  /** Lit une sauvegarde et dit ce qu'elle contient. Rien n'est encore modifié. */
  async inspect(): Promise<BackupInfo | null> {
    const file = (await this.s.host.pickFiles({ name: 'Sauvegarde Agent MKDD', extensions: ['zip'] }))[0]; if (!file) return null; const bad = (h: string) => new StudioError('backup', 'Ce fichier n’est pas une sauvegarde Agent MKDD lisible.', h);
    if ((await fs.stat(file)).size > MAX) throw bad('Il est trop volumineux.'); const b = new Uint8Array(await fs.readFile(file)); let z: Files, sum = 0;
    try { z = unzipSync(b, { filter: f => { if (!OK.test(f.name) || f.name.split('/').includes('..')) return false; sum += f.originalSize; if (sum > MAX) throw new Error('trop gros'); return true; } }); } catch { throw bad('Il est abîmé ou incomplet. Choisissez une autre sauvegarde.'); }
    const c = this.read<Config>(z, 'config.json'); if (!c || !Array.isArray(c.projects)) throw bad('Choisissez le fichier ZIP créé avec « Exporter ».'); if ((c.schema ?? 0) > SCHEMA) throw new StudioError('schema', 'Cette sauvegarde vient d’une version plus récente de l’application.', 'Installez la dernière version, puis recommencez.');
    const ss = this.sessions(z), ds = this.docs(z), q = this.questions(z), here = new Map((await this.s.store.listSessions()).map(x => [x.id, x.updatedAt])), bank = new Map((await this.s.bank.list()).map(x => [x.id, x.updatedAt])); let nd = 0; for (const d of ds) { const m = await this.s.docs.meta(d.id).catch(() => undefined); if (!m || m.updatedAt < d.updatedAt) nd++; }
    const token = uid('b'); this.opened.clear(); this.opened.set(token, { file, z });
    return { token, file: path.basename(file), date: this.read<{ date: number }>(z, 'sauvegarde.json')?.date ?? ((await fs.stat(file)).mtimeMs), sessions: ss.length, documents: ds.length, questions: q.length, newer: { sessions: ss.filter(x => (here.get(x.id) ?? 0) < x.updatedAt).length, documents: nd, questions: q.filter((x: any) => (bank.get(x?.id) ?? 0) < (x?.updatedAt ?? 1)).length }, projects: c.projects.map(p => String(p?.name ?? '')).filter(Boolean), settings: !!c.settings };
  }
  close() { this.opened.clear(); }
  private read<T>(z: Files, n: string): T | undefined { try { return z[n] && JSON.parse(strFromU8(z[n])); } catch { return undefined; } }
  private sessions(z: Files) { return Object.keys(z).filter(n => n.startsWith('sessions/')).map(n => ({ n, x: this.read<Session>(z, n) })).filter(({ n, x }) => x && n === `sessions/${x.id}.json` && Array.isArray(x.items) && Array.isArray(x.llm) && typeof x.projectId === 'string').map(({ x }) => ({ ...x!, title: String(x!.title ?? 'Discussion'), plan: Array.isArray(x!.plan) ? x!.plan : [], usage: { ...{ input: 0, output: 0, cost: 0, unpriced: 0 }, ...x!.usage }, updatedAt: Number(x!.updatedAt) || 1 })); }
  private docs(z: Files) { return Object.keys(z).filter(n => n.endsWith('/meta.json')).map(n => ({ n, x: this.read<DocMeta & { sauvegarde?: { images: Record<string, string> } }>(z, n) })).filter(({ n, x }) => x && n === `documents/${x.id}/meta.json` && Array.isArray(x.versions) && typeof x.projectId === 'string').map(({ x }) => x!); }
  private questions(z: Files) { const l = this.read<{ items: any[] }>(z, 'banque.json')?.items; return Array.isArray(l) ? l : []; }

  /** Ajoute ce qui manque et garde toujours l'élément le plus récent. Rien de ce qui existe n'est effacé. */
  async restore(token: string, o: { settings: boolean }): Promise<RestoreResult> {
    const s = this.s, op = this.opened.get(token); if (!op) throw new StudioError('backup', 'Choisissez de nouveau la sauvegarde.'); if (s.agent.running().length) throw new StudioError('busy', 'Une tâche est en cours.', 'Arrêtez-la ou attendez la fin, puis restaurez.');
    const { z } = op, c = this.read<Config>(z, 'config.json')!, cfg = s.store.config;
    // Copie de sécurité d'abord : cette restauration peut elle-même être défaite.
    const dir = s.store.p('avant-restauration'), copy = path.join(dir, `avant-restauration-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.zip`); await writeAtomic(copy, await this.pack(false)); for (const f of (await fs.readdir(dir)).sort().slice(0, -3)) await fs.rm(path.join(dir, f), { force: true });
    const ids = new Map<string, string>(), sessions = this.sessions(z), docs = this.docs(z);
    for (const p of c.projects) if (p && typeof p.id === 'string' && (sessions.some(x => x.projectId === p.id) || docs.some(x => x.projectId === p.id) || (p.memory as any)?.length || p.instructions)) ids.set(p.id, (await this.project(p)).id);
    const orphan = [...sessions, ...docs].find(x => !ids.has(x.projectId)); if (orphan) { const p = await this.project({ id: uid('j'), name: 'Éléments restaurés', path: '', instructions: '', memory: [], createdAt: Date.now(), openedAt: 0 }); for (const x of [...sessions, ...docs]) if (!ids.has(x.projectId)) ids.set(x.projectId, p.id); }
    const r: RestoreResult = { sessions: 0, documents: 0, questions: 0, settings: false, files: 0, copy }, here = new Map((await s.store.listSessions()).map(x => [x.id, x.updatedAt]));
    for (const x of sessions) if ((here.get(x.id) ?? 0) < x.updatedAt) { await writeAtomic(s.store.p('sessions', x.id + '.json'), JSON.stringify({ ...x, projectId: ids.get(x.projectId) })); r.sessions++; }
    for (const { sauvegarde, ...m } of docs) {
      const now = await s.docs.meta(m.id).catch(() => undefined); if (now && now.updatedAt >= m.updatedAt) continue; const project = cfg.projects.find(p => p.id === ids.get(m.projectId))!, root = await realish(project.path), out = path.join(root, 'Documents'), made = new Map<string, string>();
      for (const n of Object.keys(z).filter(k => k.startsWith(`fichiers/${m.id}/`))) { const f = path.join(out, path.basename(n)), had = await fs.readFile(f).catch(() => undefined); if (!had) { await writeAtomic(f, Buffer.from(z[n])); r.files++; } made.set(path.basename(n), f); }
      for (const [p, n] of Object.entries(sauvegarde?.images ?? {})) { const f = path.resolve(root, p); if (inside(root, await realish(f)) && /\.(png|jpe?g|gif|webp)$/i.test(f) && z[n] && OK.test(n) && !existsSync(f)) { await writeAtomic(f, Buffer.from(z[n])); r.files++; } }
      for (const n of Object.keys(z).filter(k => k.startsWith(`documents/${m.id}/`) && !k.endsWith('/meta.json'))) if (this.read(z, n)) await writeAtomic(s.store.p(...n.split('/')), Buffer.from(z[n]));
      // Un document ne peut désigner que ses propres PDF et Word, dans son projet.
      const versions = m.versions.filter(v => Number.isInteger(v?.n) && z[`documents/${m.id}/v${v.n}.json`]).map(v => ({ ...v, files: (Array.isArray(v.files) ? v.files : []).map(f => made.get(String(f).split(/[\\/]/).pop()!) ?? (/\.(pdf|docx)$/i.test(String(f)) && inside(root, path.resolve(String(f))) && existsSync(String(f)) ? path.resolve(String(f)) : undefined)).filter((f): f is string => !!f) }));
      await writeAtomic(s.store.p('documents', m.id, 'meta.json'), JSON.stringify({ ...m, projectId: project.id, versions })); r.documents++;
    }
    for (const n of Object.keys(z).filter(k => k.startsWith('banque/'))) { const f = path.join(s.bank.images(), path.basename(n)); if (!existsSync(f)) await writeAtomic(f, Buffer.from(z[n])); }
    r.questions = await s.bank.merge(this.questions(z));
    if (!(await fs.stat(s.store.p('usage.jsonl')).catch(() => undefined)) && z['usage.jsonl']) await writeAtomic(s.store.p('usage.jsonl'), Buffer.from(z['usage.jsonl']));
    for (const n of Object.keys(z)) if (n.startsWith('bibliotheque/')) { const [, id, name] = n.split('/'); await s.library.restore(id, name, z[n]); }
    if (o.settings && c.settings) this.settings(c, cfg), r.settings = true;
    if (sessions.length) cfg.settings.onboarded = cfg.settings.onboarded || !!cfg.settings.userName; await s.store.save(); await s.store.reload(); this.opened.clear();
    void s.journal.add({ kind: 'donnees', text: `Sauvegarde restaurée : ${r.sessions} discussions, ${r.documents} documents, ${r.questions} questions`, result: 'ok' }); return r;
  }
  /** Le nom, l'apparence et les limites. Jamais les clés, les autorisations ni le niveau d'accès. */
  private settings(c: Config, cfg: Config) {
    const x: any = c.settings, y = cfg.settings, str = (k: 'appName' | 'userName' | 'school' | 'theme', n = 80) => { if (typeof x[k] === 'string' && x[k]) (y as any)[k] = x[k].slice(0, n); }; str('appName'); y.appName = renamed(y.appName); str('userName'); str('school', 160); if (['cahier', 'sousbois', 'ardoise', 'nuit', 'grenat', 'auto'].includes(x.theme)) str('theme');
    if (typeof x.logo === 'string' && x.logo.length < 3_000_000 && /^data:image\/(png|jpeg|webp|gif);base64,/.test(x.logo)) y.logo = x.logo; for (const k of ['taskUsd', 'monthUsd', 'taskTokens'] as const) if (x.budget?.[k] >= 0) y.budget[k] = Number(x.budget[k]); if (typeof x.team === 'boolean') y.team = x.team; if (typeof x.reduceMotion === 'boolean') y.reduceMotion = x.reduceMotion; if (x.quick && typeof x.quick === 'object') y.quick = { ...x.quick, ...y.quick };
  }
  /** Le même projet s'il existe encore, sinon un dossier neuf. */
  private async project(p: Project): Promise<Project> {
    const l = this.s.store.config.projects, hit = l.find(x => x.id === p.id) ?? l.find(x => p.path && path.resolve(x.path).toLowerCase() === path.resolve(p.path).toLowerCase());
    if (hit) { if (!existsSync(hit.path)) await fs.mkdir(hit.path, { recursive: true }); if (!hit.instructions && typeof p.instructions === 'string') hit.instructions = p.instructions; if (Array.isArray(p.memory)) hit.memory = [...new Set([...hit.memory, ...p.memory.map(String)])]; return hit; }
    const base = path.join(this.s.host.documentsDir, 'Agent Studio'), name = String(p.name ?? 'Projet').replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ').trim().replace(/^\.+|[. ]+$/g, '').slice(0, 60) || 'Projet'; let dir = path.join(base, name);
    // Même ordinateur : le dossier d'origine sert encore, s'il est bien celui d'un projet de l'application.
    const old = typeof p.path === 'string' && path.isAbsolute(p.path) && inside(base, path.resolve(p.path)) && existsSync(p.path) ? path.resolve(p.path) : undefined;
    if (old) dir = old; else for (let k = 2; existsSync(dir) && l.some(x => path.resolve(x.path) === path.resolve(dir)); k++) dir = path.join(base, `${name} (${k})`); await fs.mkdir(dir, { recursive: true });
    const n: Project = { id: /^[a-z0-9]+$/i.test(p.id) ? p.id : uid('j'), name: String(p.name ?? 'Projet').slice(0, 80), path: dir, instructions: typeof p.instructions === 'string' ? p.instructions : '', memory: Array.isArray(p.memory) ? p.memory.map(String) : [], createdAt: Number(p.createdAt) || Date.now(), openedAt: Number(p.openedAt) || 0 }; l.push(n); return n;
  }
}
