import { diffWordsWithSpace } from 'diff';
import { existsSync, readFileSync, promises as fs } from 'node:fs';
import path from 'node:path';
import type { Block, DocDiff, DocIssue, DocMeta, DocReport, DocSpec, DocTarget, DocVersion, Section, Settings } from '../../shared/types';
import type { Host } from '../host';
import { inside, readJson, realish, StudioError, uid, writeAtomic } from '../util';
import { imageSize, renderDocx } from './docx';
import { renderHtml } from './html';
import { L, wantsToc } from './labels';
import { pdfInfo } from './pdf';
import { verifySpec } from './verify';

const slug = (s: string) => s.normalize('NFC').replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '').slice(0, 70) || 'Document';
const TYPES = ['text', 'formula', 'table', 'diagram', 'image', 'callout', 'question', 'pagebreak'];

/** Contrôle la structure envoyée par le modèle et corrige les écarts sans conséquence. */
export function cleanSection(x: any, i = 0): Section {
  if (typeof x === 'string') try { x = JSON.parse(x); } catch { /* signalé ci-dessous */ }
  if (!x || typeof x !== 'object' || !x.title) throw new StudioError('doc', `Section ${i + 1} : titre manquant.`);
  let blocks = x.blocks; if (typeof blocks === 'string') try { blocks = JSON.parse(blocks); } catch { blocks = [{ type: 'text', text: blocks }]; }
  if (!Array.isArray(blocks)) throw new StudioError('doc', `Section « ${x.title} » : « blocks » doit être une liste.`);
  const id = String(x.id || uid('s')).normalize('NFD').replace(/[^\w-]/g, '').slice(0, 40) || uid('s');
  const bad = (w: string): never => { throw new StudioError('doc', `Section « ${x.title} » : ${w}`); };
  return { id, title: String(x.title), level: x.level === 2 ? 2 : 1, ...(/^[ABCD]$/.test(x.criterion ?? '') ? { criterion: x.criterion } : {}), blocks: blocks.map((b: any, k: number): Block => {
    if (typeof b === 'string') return { type: 'text', text: b };
    if (!TYPES.includes(b?.type)) bad(`bloc ${k + 1}, type inconnu « ${b?.type} ». Types possibles : ${TYPES.join(', ')}.`);
    if (['text', 'callout', 'question'].includes(b.type) && typeof b.text !== 'string') bad(`bloc ${k + 1} (${b.type}), champ « text » manquant.`);
    if (b.type === 'formula' && !b.latex) bad(`bloc ${k + 1}, champ « latex » manquant.`);
    if (b.type === 'table' && (!Array.isArray(b.headers) || !Array.isArray(b.rows) || b.rows.some((r: any) => !Array.isArray(r)))) bad(`bloc ${k + 1}, un tableau exige « headers » et « rows ».`);
    if (b.type === 'diagram' && !b.diagram?.type) bad(`bloc ${k + 1}, champ « diagram » manquant.`);
    if (b.type === 'image' && !b.path) bad(`bloc ${k + 1}, champ « path » manquant.`);
    if (b.type === 'question' && b.parts && !Array.isArray(b.parts)) bad(`bloc ${k + 1}, « parts » doit être une liste.`);
    if (b.type === 'question') for (const p of b.parts ?? []) if (typeof p?.text !== 'string') bad(`bloc ${k + 1}, une partie n’a pas de texte.`);
    return b;
  }) };
}

export class Documents {
  constructor(private dir: string, private host: Host, private settings: () => Settings, private emit: (m: DocMeta) => void) {}
  private file = (id: string, f: string) => { if (!/^d[a-f0-9]+$/.test(id)) throw new StudioError('doc', 'Document inconnu.'); return path.join(this.dir, id, f); };
  async meta(id: string) { const m = await readJson<DocMeta>(this.file(id, 'meta.json')); if (!m) throw new StudioError('doc', `Document « ${id} » introuvable.`); return m; }
  async spec(id: string, n?: number) { const s = await readJson<DocSpec>(this.file(id, n ? `v${n}.json` : 'draft.json')); if (!s) throw new StudioError('doc', 'Version introuvable.'); return s; }
  async list(projectId: string) {
    const ids = await fs.readdir(this.dir).catch(() => []); const all = await Promise.all(ids.map(i => this.meta(i).catch(() => null)));
    return all.filter((m): m is DocMeta => !!m && m.projectId === projectId).sort((a, b) => b.updatedAt - a.updatedAt);
  }
  private async save(m: DocMeta) { m.updatedAt = Date.now(); await writeAtomic(this.file(m.id, 'meta.json'), JSON.stringify(m)); this.emit(m); }
  async writeDraft(id: string, s: DocSpec) { const m = await this.meta(id); await writeAtomic(this.file(id, 'draft.json'), JSON.stringify(s)); m.dirty = true; m.title = s.title; m.kind = s.kind; m.lang = s.lang; await this.save(m); }
  async create(projectId: string, sessionId: string | undefined, x: any): Promise<DocMeta> {
    if (!x.title) throw new StudioError('doc', 'Titre manquant.');
    const st = this.settings(), id = uid('d');
    const secs: any[] = Array.isArray(x.sections) ? x.sections : [];
    const spec: DocSpec = { ...x, title: String(x.title), kind: ['myp', 'manuel', 'fiche', 'libre'].includes(x.kind) ? x.kind : 'libre', lang: x.lang === 'en' ? 'en' : 'fr', school: x.school || st.school || undefined, logo: st.logo, sections: secs.map(cleanSection) };
    const m: DocMeta = { id, projectId, sessionId, title: spec.title, kind: spec.kind, lang: spec.lang, createdAt: Date.now(), updatedAt: Date.now(), versions: [], dirty: true };
    await writeAtomic(this.file(id, 'draft.json'), JSON.stringify(spec)); await this.save(m); return m;
  }
  async putSection(id: string, raw: any, afterId?: string) {
    const s = await this.spec(id), x = cleanSection(raw), i = s.sections.findIndex(k => k.id === x.id);
    if (i >= 0) s.sections[i] = x; else { const j = s.sections.findIndex(k => k.id === afterId); s.sections.splice(j < 0 ? s.sections.length : j + 1, 0, x); }
    await this.writeDraft(id, s); return { id: x.id, replaced: i >= 0 };
  }
  async removeSection(id: string, sid: string) { const s = await this.spec(id); s.sections = s.sections.filter(k => k.id !== sid); await this.writeDraft(id, s); }

  private images(root: string) {
    const base = readFileSyncSafe; return {
      buf: (p: string) => { const f = path.resolve(root, p); return inside(root, f) ? base(f) : undefined; },
    };
  }
  async html(id: string, root: string, o: { version?: number; answers: boolean }) {
    const real = await realish(root), im = this.images(real);
    return renderHtml(await this.spec(id, o.version), { answers: o.answers, screen: true, image: p => dataUrl(im.buf(p)) });
  }

  /** Aperçu de quelques éléments seulement, corrigé compris. */
  async bits(spec: DocSpec, root: string, only: DocTarget[]) { const im = this.images(await realish(root)); return renderHtml(spec, { answers: true, only, image: p => dataUrl(im.buf(p)) }); }

  /** Vérifie, met en page en deux passes (pour le sommaire), exporte et crée une version. */
  async finalize(id: string, root: string, folder: string, note: string, formats: ('pdf' | 'docx')[] = ['pdf', 'docx']): Promise<{ meta: DocMeta; version: DocVersion }> {
    const m = await this.meta(id), spec = await this.spec(id); if (!spec.sections.length) throw new StudioError('doc', 'Le document ne contient encore aucune section.');
    const real = await realish(root), im = this.images(real), v = verifySpec(spec), issues: DocIssue[] = [...v.issues], n = (m.versions.at(-1)?.n ?? 0) + 1;
    const hasAnswers = JSON.stringify(spec.sections).includes('"answer"'); let pages = 0, answerPages: number | undefined; const files: string[] = [];
    const out = path.join(real, folder); await fs.mkdir(out, { recursive: true });
    for (const answers of hasAnswers ? [false, true] : [false]) {
      const seen = new Set<string>(), opts = { answers, image: (p: string) => dataUrl(im.buf(p)), onIssue: (where: string, text: string) => { if (!answers && !seen.has(text)) issues.push({ level: 'error', where, text }); seen.add(text); } };
      let r = await this.host.htmlToPdf(renderHtml(spec, opts)), info = await pdfInfo(r.pdf);
      if (wantsToc(spec)) { const known = info.dests; r = await this.host.htmlToPdf(renderHtml(spec, { ...opts, pages: known })); info = await pdfInfo(r.pdf); const miss = spec.sections.filter(s => !known[s.id]); if (miss.length) issues.push({ level: 'error', text: `Sommaire : page introuvable pour ${miss.map(s => `« ${s.title} »`).join(', ')}.` }); if (JSON.stringify(known) !== JSON.stringify(info.dests)) issues.push({ level: 'error', text: 'Sommaire : des numéros de page ont bougé pendant la mise en page.' }); }
      for (const o of r.overflow) issues.push({ level: 'warn', where: answers ? L[spec.lang].answerOf : undefined, text: `Élément trop large pour la page : ${o}` });
      for (const b of info.blank) issues.push({ level: 'warn', where: answers ? L[spec.lang].answerOf : undefined, text: `Page ${b} vide.` });
      if (answers) answerPages = info.pages; else pages = info.pages;
      const name = `${slug(spec.title)}${answers ? ` - ${L[spec.lang].answerOf}` : ''} - v${n}`;
      const put = async (ext: string, b: Buffer) => { let f = path.join(out, `${name}.${ext}`); for (let k = 2; existsSync(f); k++) f = path.join(out, `${name} (${k}).${ext}`); await writeAtomic(f, b); files.push(f); };
      if (formats.includes('pdf')) await put('pdf', r.pdf);
      if (formats.includes('docx')) await put('docx', await renderDocx(spec, { answers, pages: info.dests, png: (s, w, h) => this.host.svgToPng(s, w, h), image: p => { const b = im.buf(p), z = b && imageSize(b); return b && z ? { data: b, ...z } : undefined; } }));
    }
    const report: DocReport = { ok: !issues.some(i => i.level === 'error'), checked: v.checked, passed: v.passed, pages, answerPages, issues };
    const version: DocVersion = { n, ts: Date.now(), note, files, report };
    await writeAtomic(this.file(id, `v${n}.json`), JSON.stringify(spec)); m.versions.push(version); m.dirty = false; await this.save(m); return { meta: m, version };
  }
  async restore(id: string, n: number, root: string, folder: string) { const s = await this.spec(id, n); await this.writeDraft(id, s); return this.finalize(id, root, folder, `Retour à la version ${n}`); }
  async remove(id: string) { await fs.rm(path.dirname(this.file(id, 'x')), { recursive: true, force: true }); }
  async compare(id: string, a: number, b: number): Promise<DocDiff[]> {
    const [x, y] = await Promise.all([this.spec(id, a), this.spec(id, b)]), out: DocDiff[] = [];
    const one = (p: Section | undefined, q: Section | undefined) => { const A = p ? sectionText(p) : '', B = q ? sectionText(q) : ''; out.push({ sectionId: (q ?? p)!.id, title: (q ?? p)!.title, status: !p ? 'added' : !q ? 'removed' : A === B ? 'same' : 'changed', parts: A === B ? [{ text: A, op: 'same' }] : diffWordsWithSpace(A, B).map(c => ({ text: c.value, op: c.added ? 'add' : c.removed ? 'del' : 'same' })) }); };
    for (const s of y.sections) one(x.sections.find(k => k.id === s.id), s); for (const s of x.sections) if (!y.sections.some(k => k.id === s.id)) one(s, undefined); return out;
  }
}
const readFileSyncSafe = (f: string) => { try { return readFileSync(f); } catch { return undefined; } };
const dataUrl = (b?: Buffer) => { const z = b && b.length > 24 ? imageSize(b) : undefined; return b && z ? `data:image/${z.type === 'jpg' ? 'jpeg' : z.type};base64,${b.toString('base64')}` : undefined; };
export function sectionText(s: Section): string {
  const o = [s.title]; const ck = (c?: { expr: string; expected: string }[]) => (c ?? []).map(k => `[contrôle] ${k.expr} = ${k.expected}`);
  for (const b of s.blocks) switch (b.type) {
    case 'text': o.push(b.text); break; case 'formula': o.push(b.latex); break; case 'table': o.push(b.caption ?? '', b.headers.join(' | '), ...b.rows.map(r => r.join(' | '))); break;
    case 'diagram': o.push(`[Figure] ${b.caption ?? ''} ${JSON.stringify(b.diagram)}`); break; case 'image': o.push(`[Image] ${b.path}`); break; case 'callout': o.push(`${b.title ?? 'Encadré'} : ${b.text}`); break;
    case 'question': o.push(`Question${b.marks ? ` (${b.marks})` : ''} : ${b.text}`, ...(b.answer ? [`Réponse : ${b.answer}`] : []), ...ck(b.checks), ...(b.parts ?? []).flatMap((p, i) => [`${p.label ?? 'abcdefghij'[i]}) ${p.text}${p.marks ? ` (${p.marks})` : ''}`, ...(p.answer ? [`Réponse : ${p.answer}`] : []), ...ck(p.checks)])); break;
  }
  return o.filter(Boolean).join('\n');
}
