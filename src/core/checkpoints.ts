import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { FileChange } from '../shared/types';
import { readLines } from './store';
import { IGNORED, inside, sha, StudioError, uid, writeAtomic } from './util';

const MAX_FILE = 5 * 1024 * 1024, MAX_FILES = 5000, MAX_TOTAL = 150 * 1024 * 1024;

type Ctx = { sessionId: string; projectId: string; runId: string };

/** Garde une copie de chaque fichier avant modification, pour pouvoir annuler. */
export class Checkpoints {
  private all: FileChange[] = [];
  private cache = new Map<string, { mtime: number; size: number; hash: string }>();
  private q: Promise<unknown> = Promise.resolve();
  constructor(private dir: string, private changed: (sessionId: string) => void) {}
  async load() {
    await fs.mkdir(path.join(this.dir, 'blobs'), { recursive: true });
    const by = new Map<string, FileChange>();
    for (const c of await readLines<FileChange>(path.join(this.dir, 'changes.jsonl'))) by.set(c.id, c);
    this.all = [...by.values()];
  }
  private blob = (h: string) => path.join(this.dir, 'blobs', h.slice(0, 2), h);
  private async put(b: Buffer) { const h = sha(b); await fs.access(this.blob(h)).catch(() => writeAtomic(this.blob(h), b)); return h; }
  readBlob = (h: string) => fs.readFile(this.blob(h));
  private append(c: FileChange) { this.q = this.q.catch(() => {}).then(() => fs.appendFile(path.join(this.dir, 'changes.jsonl'), JSON.stringify(c) + '\n')); return this.q; }

  async capture(file: string): Promise<string | null> {
    try { return await this.put(await fs.readFile(file)); }
    catch (e: any) { if (e.code === 'ENOENT') return null; throw e; }
  }
  async record(ctx: Ctx, file: string, before: string | null, after: string | null, via: FileChange['via']) {
    if (before === after) return;
    const c: FileChange = { id: uid(), ...ctx, path: file, before, after, ts: Date.now(), undone: false, via };
    this.all.push(c); await this.append(c); this.changed(ctx.sessionId);
  }
  /** Encadre une modification de fichier par une sauvegarde avant et après. */
  async around<T>(ctx: Ctx, files: string[], via: FileChange['via'], fn: () => Promise<T>): Promise<T> {
    const before = await Promise.all(files.map(f => this.capture(f)));
    try { return await fn(); }
    finally { for (let i = 0; i < files.length; i++) await this.record(ctx, files[i], before[i], await this.capture(files[i]).catch(() => before[i]), via); }
  }

  /** Photographie le projet : une commande peut modifier n'importe quel fichier. */
  async snapshot(root: string): Promise<{ files: Map<string, string>; partial: boolean }> {
    const files = new Map<string, string>(); let total = 0, partial = false;
    const walk = async (dir: string): Promise<void> => {
      for (const e of await fs.readdir(dir, { withFileTypes: true }).catch(() => [])) {
        const f = path.join(dir, e.name);
        if (e.isDirectory()) { if (!IGNORED.has(e.name)) await walk(f); continue; }
        if (!e.isFile()) continue;
        if (files.size >= MAX_FILES) { partial = true; return; }
        try {
          const st = await fs.stat(f);
          if (st.size > MAX_FILE) { partial = true; continue; }
          const c = this.cache.get(f);
          if (c && c.mtime === st.mtimeMs && c.size === st.size) { files.set(f, c.hash); continue; }
          if ((total += st.size) > MAX_TOTAL) { partial = true; continue; }
          const hash = await this.put(await fs.readFile(f));
          this.cache.set(f, { mtime: st.mtimeMs, size: st.size, hash }); files.set(f, hash);
        } catch { partial = true; }
      }
    };
    await walk(root); return { files, partial };
  }
  async diffSnapshot(ctx: Ctx, root: string, before: { files: Map<string, string>; partial: boolean }) {
    const after = await this.snapshot(root); const touched: string[] = [];
    for (const f of new Set([...before.files.keys(), ...after.files.keys()])) {
      const b = before.files.get(f) ?? null, a = after.files.get(f) ?? null;
      if (a === b || (before.partial && b === null) || (after.partial && a === null)) continue;
      await this.record(ctx, f, b, a, 'commande'); touched.push(f);
    }
    return touched;
  }

  list = (sessionId: string) => this.all.filter(c => c.sessionId === sessionId);
  get = (id: string) => { const c = this.all.find(x => x.id === id); if (!c) throw new StudioError('change', 'Modification introuvable.'); return c; };
  async contents(id: string) {
    const c = this.get(id); const read = async (h: string | null) => (h === null ? null : (await this.readBlob(h)).toString('utf8'));
    return { change: c, before: await read(c.before), after: await read(c.after) };
  }

  /** Annule (ou rétablit) une modification. Refuse d'écraser un changement plus récent, sauf `force`. */
  async toggle(id: string, root: string, force = false) {
    const c = this.get(id), from = c.undone ? c.before : c.after, to = c.undone ? c.after : c.before;
    if (!inside(root, c.path)) throw new StudioError('change', 'Ce fichier est en dehors du projet.');
    const now = await this.capture(c.path);
    if (now !== from && now !== to && !force) throw new StudioError('conflict', `« ${path.basename(c.path)} » a encore changé depuis cette modification.`, 'Annulez d’abord la modification la plus récente, ou confirmez pour écraser.');
    if (now !== to) {
      if (to === null) await fs.rm(c.path, { force: true });
      else await writeAtomic(c.path, await this.readBlob(to));
    }
    c.undone = !c.undone; await this.append(c); this.changed(c.sessionId);
  }
  /** Annule toutes les modifications d'une tâche, de la plus récente à la plus ancienne. */
  async undoRun(sessionId: string, runId: string | null, root: string) {
    const list = this.all.filter(c => c.sessionId === sessionId && !c.undone && (!runId || c.runId === runId)).reverse();
    const failed: string[] = [];
    for (const c of list) try { await this.toggle(c.id, root); } catch { failed.push(path.basename(c.path)); }
    return { undone: list.length - failed.length, failed };
  }
}
