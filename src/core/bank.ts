import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { BankItem, BankOffer, Block, Criterion, DocMeta, DocSpec, DocTarget } from '../shared/types';
import { questionMarks, criterionName } from './docs/labels';
import { imageSize } from './docs/docx';
import { cleanSection } from './docs/manager';
import type { Studio } from './studio';
import { inside, readJson, realish, sha, StudioError, uid, writeAtomic } from './util';

type Q = Extract<Block, { type: 'question' }>;
const CRITERIA = ['A', 'B', 'C', 'D'] as const, line = (x: unknown, n = 80) => String(x ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
export const question = (i: { blocks: Block[] }) => i.blocks.find((b): b is Q => b.type === 'question')!;
/** Même énoncé et même corrigé, même classe : c'est la même question. */
const same = (i: Pick<BankItem, 'blocks' | 'level'>) => sha(JSON.stringify([i.level.toLowerCase(), i.blocks.map(b => (b.type === 'question' ? { ...b, criterion: undefined } : b))]));
/** Comparaison sans accents ni majuscules. */
export const fold = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
export const textOf = (i: BankItem) => fold([i.subject, i.level, i.chapter, i.source, JSON.stringify(i.blocks)].join(' '));

export class Bank {
  private items?: BankItem[]; private queue: Promise<unknown> = Promise.resolve();
  constructor(private s: Studio) {}
  private file = () => path.join(this.s.dir, 'banque.json'); images = () => path.join(this.s.dir, 'banque');
  async list(): Promise<BankItem[]> {
    if (this.items) return this.items; let x: { items?: BankItem[] } | undefined;
    try { x = await readJson(this.file()); } catch { await fs.rename(this.file(), this.file().replace('.json', `.illisible-${Date.now()}.json`)).catch(() => {}); x = await readJson<{ items: BankItem[] }>(this.file().replace('.json', '.bak.json')).catch(() => undefined); }
    return (this.items ??= Array.isArray(x?.items) ? x.items.filter(i => i?.id && Array.isArray(i.blocks) && question(i)) : []);
  }
  /** Les écritures se suivent : deux ajouts simultanés ne s'effacent pas. */
  private change<T>(f: (l: BankItem[]) => T | Promise<T>): Promise<T> {
    const p = this.queue.catch(() => {}).then(async () => { const l = [...(await this.list())], r = await f(l), old = await fs.readFile(this.file()).catch(() => undefined); if (old) await writeAtomic(this.file().replace('.json', '.bak.json'), old); await writeAtomic(this.file(), JSON.stringify({ v: 1, items: l })); this.items = l; this.s.emit('bank', { count: l.length }); return r; }); this.queue = p; return p;
  }
  /** Contrôle une question, d'où qu'elle vienne. */
  clean(x: any): BankItem {
    const b = cleanSection({ title: 'Question', blocks: x?.blocks }).blocks.filter(k => k.type !== 'pagebreak'), q = b.filter(k => k.type === 'question') as Q[]; if (q.length !== 1) throw new StudioError('bank', 'Une fiche contient une seule question.'); if (!q[0].text.trim()) throw new StudioError('bank', 'Écrivez l’énoncé de la question.');
    const c = CRITERIA.find(k => k === (x.criterion ?? q[0].criterion)), { criterion: _, ...rest } = q[0], full: Block = c ? { ...rest, criterion: c } : rest;
    return { id: /^q[a-f0-9]{8,40}$/.test(x.id ?? '') ? x.id : uid('q'), subject: line(x.subject), level: line(x.level, 40), chapter: line(x.chapter, 120), ...(c ? { criterion: c } : {}), lang: x.lang === 'en' ? 'en' : 'fr', blocks: b.map(k => (k.type === 'question' ? full : k)), marks: questionMarks(full as Q), ...(x.source ? { source: line(x.source, 160) } : {}), createdAt: Number(x.createdAt) || Date.now(), updatedAt: Number(x.updatedAt) || Date.now() };
  }
  async save(x: any) { const i = this.clean({ ...x, updatedAt: Date.now() }); if (!i.level) throw new StudioError('bank', 'Indiquez la classe.'); if (!i.chapter) throw new StudioError('bank', 'Indiquez le chapitre.'); return this.change(l => { const k = l.findIndex(y => y.id === i.id); if (k >= 0) l[k] = i; else l.unshift(i); return i; }); }
  remove(ids: string[]) { return this.change(l => { const out = l.filter(i => ids.includes(i.id)), keep = l.filter(i => !ids.includes(i.id)); l.splice(0, l.length, ...keep); return out; }); }
  /** Ajoute sans créer de doublon. */
  add(list: BankItem[]) { return this.change(l => { const seen = new Set(l.map(same)); let added = 0; for (const i of list) { const k = same(i); if (seen.has(k) || l.some(y => y.id === i.id)) continue; seen.add(k); l.unshift(i); added++; } return { added, known: list.length - added }; }); }

  // ── D'un document vers la banque ──
  /** Données placées juste avant la question : sans elles, l'énoncé ne se comprendrait plus. */
  private context(spec: DocSpec, t: DocTarget) { const l = spec.sections.find(s => s.id === t.section)?.blocks ?? []; let k = t.block; while (k > 0 && !['question', 'pagebreak'].includes(l[k - 1].type)) k--; return l.slice(k, t.block); }
  private async root(m: DocMeta) { return realish(this.s.project(m.projectId).path); }
  /** Une image est copiée dans la banque : la question reste complète même si le projet disparaît. */
  private async keep(blocks: Block[], root: string) { const out: Block[] = []; for (const b of blocks) { if (b.type !== 'image') { out.push(b); continue; } if (/^banque:[a-f0-9]{40,64}\.(png|jpg)$/.test(b.path)) { out.push(b); continue; } const f = await realish(path.resolve(root, b.path)), d = inside(root, f) ? await fs.readFile(f).catch(() => undefined) : undefined, z = d && imageSize(d); if (!d || !z) continue; const n = `${sha(d)}.${z.type}`; await writeAtomic(path.join(this.images(), n), d); out.push({ ...b, path: 'banque:' + n }); } return out; }
  async offer(docId: string): Promise<BankOffer> {
    const spec = await this.s.docs.spec(docId), known = new Set((await this.list()).map(same)), NAMES: Record<string, string> = { text: 'texte', formula: 'formule', table: 'tableau', diagram: 'figure', image: 'image', callout: 'encadré' }, out: BankOffer['questions'] = [];
    for (const s of spec.sections) s.blocks.forEach((b, block) => { if (b.type !== 'question') return; const target = { section: s.id, block }, ctx = this.context(spec, target), full = [...ctx, b]; out.push({ target, text: [b.text, ...(b.parts ?? []).map(p => p.text)].join(' '), marks: questionMarks(b), criterion: b.criterion ?? s.criterion, context: ctx.map(c => NAMES[c.type] ?? 'élément'), known: known.has(same({ level: line(spec.level, 40), blocks: this.clean({ blocks: full }).blocks })) }); });
    return { subject: spec.subject ?? '', level: spec.level ?? '', questions: out };
  }
  async fromDoc(o: { docId: string; items: { target: DocTarget; criterion?: Criterion }[]; subject: string; level: string; chapter: string; context: boolean }) {
    if (!o.level?.trim() || !o.chapter?.trim()) throw new StudioError('bank', 'Indiquez la classe et le chapitre.'); const m = await this.s.docs.meta(o.docId), spec = await this.s.docs.spec(o.docId), root = await this.root(m), l: BankItem[] = [];
    for (const { target: t, criterion } of o.items) { const s = spec.sections.find(x => x.id === t.section), b = s?.blocks[t.block]; if (b?.type !== 'question') throw new StudioError('bank', 'Cette question n’existe plus dans le document.'); l.push(this.clean({ ...o, id: undefined, lang: spec.lang, source: spec.title, criterion: criterion ?? b.criterion ?? s!.criterion, blocks: [...(o.context ? await this.keep(this.context(spec, t), root) : []), b] })); }
    return this.add(l);
  }
  /** Ajout par l'agent, après accord. */
  async fromAgent(list: any[], root: string) { const l: BankItem[] = []; for (const x of list) { const i = this.clean(x); i.blocks = await this.keep(i.blocks, root); if (!i.level || !i.chapter) throw new StudioError('bank', 'Chaque question exige « level » et « chapter ».'); l.push({ ...i, id: uid('q') }); } return this.add(l); }

  async html(id: string) {
    const i = (await this.list()).find(x => x.id === id); if (!i) throw new StudioError('bank', 'Cette question n’est plus dans la banque.');
    return this.s.docs.bits({ kind: 'libre', lang: i.lang, title: '', subject: i.subject, level: i.level, sections: [{ id: 'q', title: '', blocks: i.blocks.map(b => (b.type === 'image' ? { ...b, path: path.join(this.images(), b.path.slice(7)) } : b)) }] }, await realish(this.images()), i.blocks.map((_, block) => ({ section: 'q', block })));
  }

  // ── De la banque vers un document ──
  async insert(o: { projectId: string; ids: string[]; docId?: string; title?: string; subject?: string; level?: string; duration?: string }) {
    const all = await this.list(), l = o.ids.map(id => all.find(i => i.id === id)).filter((i): i is BankItem => !!i); if (!l.length) throw new StudioError('bank', 'Choisissez au moins une question.'); const root = await realish(this.s.project(o.projectId).path), old = o.docId ? await this.s.docs.meta(o.docId) : undefined;
    if (old && old.projectId !== o.projectId) throw new StudioError('doc', 'Ce document appartient à un autre projet.'); if (old?.sessionId && this.s.agent.running().includes(old.sessionId)) throw new StudioError('busy', 'L’agent travaille sur ce document. Attendez la fin.');
    const before = old && (await this.s.docs.spec(old.id)), lang = before?.lang ?? (l.filter(i => i.lang === 'en').length > l.length / 2 ? 'en' : 'fr'), kind = l.some(i => i.criterion) ? 'myp' : 'libre';
    if (!old && !o.title?.trim()) throw new StudioError('bank', 'Donnez un titre à l’examen.');
    const spec: DocSpec = structuredClone(before ?? { kind, lang, title: o.title!.trim(), subject: line(o.subject) || l[0].subject, level: line(o.level, 40) || l[0].level, duration: line(o.duration, 40) || undefined, cover: true, toc: false, sections: [] });
    const put = async (b: Block): Promise<Block> => { if (b.type !== 'image') return structuredClone(b); const n = b.path.slice(7), rel = `Documents/images/${n}`; await writeAtomic(path.join(root, rel), await fs.readFile(path.join(this.images(), path.basename(n)))); return { ...b, path: rel }; };
    for (const i of [...l].sort((a, b) => (a.criterion ?? 'Z').localeCompare(b.criterion ?? 'Z'))) {
      const blocks: Block[] = []; for (const b of i.blocks) blocks.push(await put(b)); const c = i.criterion, id = `banque-${(c ?? 'autres').toLowerCase()}`;
      let s = [...spec.sections].reverse().find(x => (c ? x.criterion === c || x.blocks.some(b => b.type === 'question' && b.criterion === c) : x.id === id));
      if (!s) { s = { id: spec.sections.some(x => x.id === id) ? uid('s') : id, title: (c && criterionName(spec, c)) || (c ? `${lang === 'en' ? 'Criterion' : 'Critère'} ${c}` : lang === 'en' ? 'Exercises' : 'Exercices'), ...(c ? { criterion: c } : {}), blocks: [] }; spec.sections.push(s); }
      s.blocks.push(...blocks); if (spec.totalMarks) spec.totalMarks += i.marks;
    }
    const m = old ?? (await this.s.docs.create(o.projectId, undefined, spec)); if (old) await this.s.docs.writeDraft(m.id, spec);
    try { const r = await this.s.docs.finalize(m.id, root, 'Documents', `${l.length} question${l.length > 1 ? 's' : ''} de la banque`); this.s.touched(o.projectId); return { meta: r.meta, version: r.version.n }; } catch (e) { if (before) await this.s.docs.writeDraft(m.id, before); else await this.s.docs.remove(m.id); throw e; }
  }

  /** Restauration : ajoute ce qui manque et garde la fiche la plus récente. */
  merge(list: unknown[]) { return this.change(l => { let n = 0; for (const x of list) { let i: BankItem; try { i = this.clean(x); } catch { continue; } const k = l.findIndex(y => y.id === i.id); if (k < 0) l.push(i); else if (l[k].updatedAt < i.updatedAt) l[k] = i; else continue; n++; } return n; }); }
}
