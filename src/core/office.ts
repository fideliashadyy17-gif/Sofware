/** Texte des documents Office récents : Word, Excel, PowerPoint. Aucune macro n'est exécutée. */
import { strFromU8, unzipSync } from 'fflate';
import { StudioError } from './util';

const ent = (s: string) => s.replace(/&(?:amp|lt|gt|quot|apos|#(\d+)|#x([\da-f]+));/gi, (m, d, h) => (d || h ? String.fromCodePoint(Math.min(0x10ffff, parseInt(d ?? h, d ? 10 : 16))) : { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'" }[m.toLowerCase()] ?? m));
const MAX = 120_000_000;
function open(b: Buffer, want: RegExp, what: string) {
  let total = 0; try { const z = unzipSync(new Uint8Array(b), { filter: f => { if (!want.test(f.name)) return false; total += f.originalSize; if (total > MAX) throw new StudioError('file', `Ce document ${what} est trop volumineux.`); return true; } }); return Object.fromEntries(Object.entries(z).map(([k, v]) => [k, strFromU8(v)])); }
  catch (e) { if (e instanceof StudioError) throw e; throw new StudioError('file', `Document ${what} illisible ou protégé par un mot de passe.`); }
}
export function docxText(b: Buffer) { const x = open(b, /^word\/document\.xml$/, 'Word')['word/document.xml']; if (!x) throw new StudioError('file', 'Document Word illisible.'); return ent(x.replace(/<w:tab\/>/g, '\t').replace(/<\/w:p>|<w:br\/>/g, '\n').replace(/<[^>]+>/g, '')); }
const num = (n: string) => Number(/(\d+)\.xml$/.exec(n)?.[1] ?? 0);
export function pptxText(b: Buffer) { const z = open(b, /^ppt\/slides\/slide\d+\.xml$/, 'PowerPoint'), l = Object.keys(z).sort((a, c) => num(a) - num(c)); if (!l.length) throw new StudioError('file', 'Présentation illisible.'); return l.map((n, i) => `— Diapositive ${i + 1} —\n` + ent(z[n].replace(/<\/a:p>/g, '\n').replace(/<[^>]+>/g, '')).replace(/\n{2,}/g, '\n').trim()).join('\n\n'); }

const attr = (t: string, k: string) => { const m = new RegExp(`(?:^|\\s)${k}="([^"]*)"`).exec(t); return m ? ent(m[1]) : undefined; };
const rich = (x: string) => ent([...x.replace(/<rPh[\s\S]*?<\/rPh>/g, '').matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map(m => m[1]).join(''));
const colOf = (r: string) => { let n = 0; for (const c of r.replace(/\d+$/, '')) n = n * 26 + c.charCodeAt(0) - 64; return n - 1; };
const DATE = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47]);
function date(v: number, d1904: boolean) { const d = new Date(Math.round((v + (d1904 ? 1462 : 0) - 25569) * 86400) * 1000); if (Number.isNaN(d.getTime())) return String(v); const iso = d.toISOString(), h = iso.slice(11, 16); return v < 1 ? h : h === '00:00' ? iso.slice(0, 10) : `${iso.slice(0, 10)} ${h}`; }
/** Chaque feuille en colonnes séparées par des tabulations, avec les valeurs calculées. */
export function xlsxText(b: Buffer, maxRows = 3000) {
  const z = open(b, /^xl\/(workbook|sharedStrings|styles)\.xml$|^xl\/_rels\/workbook\.xml\.rels$|^xl\/worksheets\/[^/]+\.xml$/, 'Excel'), wb = z['xl/workbook.xml']; if (!wb) throw new StudioError('file', 'Classeur Excel illisible.');
  const strs = [...(z['xl/sharedStrings.xml'] ?? '').matchAll(/<si>([\s\S]*?)<\/si>|<si\/>/g)].map(m => rich(m[1] ?? '')), rel = new Map([...(z['xl/_rels/workbook.xml.rels'] ?? '').matchAll(/<Relationship\s([^>]*)>/g)].map(m => [attr(m[1], 'Id'), attr(m[1], 'Target')])), st = z['xl/styles.xml'] ?? '', d1904 = /date1904="(1|true)"/.test(wb);
  const custom = new Set([...st.matchAll(/<numFmt\s([^>]*)>/g)].filter(m => /[dmyhs]/i.test((attr(m[1], 'formatCode') ?? '').replace(/"[^"]*"|\[[^\]]*\]|\\./g, ''))).map(m => Number(attr(m[1], 'numFmtId')))), isDate = [...(/<cellXfs[\s\S]*?<\/cellXfs>/.exec(st)?.[0] ?? '').matchAll(/<xf\s([^>]*)>/g)].map(m => { const n = Number(attr(m[1], 'numFmtId')); return DATE.has(n) || custom.has(n); });
  const out: string[] = [];
  for (const m of wb.matchAll(/<sheet\s([^>]*)>/g)) {
    const t = rel.get(attr(m[1], 'r:id')) ?? '', x = z[t.startsWith('/') ? t.slice(1) : `xl/${t}`]; if (!x) continue; const rows: string[] = []; let n = 0, over = 0, prev = 0;
    for (const r of x.matchAll(/<row(?:\s([^>]*?))?(?:\/>|>([\s\S]*?)<\/row>)/g)) {
      if (!r[2]) continue; if (n >= maxRows) { over++; continue; } const cells: string[] = []; let at = 0;
      for (const c of r[2].matchAll(/<c(?:\s([^>]*?))?(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const a = c[1] ?? '', ref = attr(a, 'r'), i = ref ? colOf(ref) : at, ty = attr(a, 't'), v = /<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/.exec(c[2] ?? '')?.[1], f = /<f(?:\s[^>]*)?>([\s\S]*?)<\/f>/.exec(c[2] ?? '')?.[1]; at = i + 1; if (i > 400) continue;
        const s = ty === 's' ? strs[Number(v)] ?? '' : ty === 'inlineStr' ? rich(c[2] ?? '') : ty === 'b' ? (v === '1' ? 'VRAI' : 'FAUX') : v === undefined ? (f ? `=${ent(f)}` : '') : ty === 'str' || ty === 'e' || ty === 'd' ? ent(v) : isDate[Number(attr(a, 's') ?? -1)] ? date(Number(v), d1904) : String(Number(Number(v).toPrecision(15)));
        cells[i] = s.replace(/[\t\r\n]+/g, ' ');
      }
      const line = Array.from(cells, c => c ?? '').join('\t').trimEnd(); if (!line) continue; const k = Number(attr(r[1] ?? '', 'r') ?? prev + 1); prev = k; rows.push(`${k}\t${line}`); n++;
    }
    out.push(`— Feuille « ${attr(m[1], 'name') ?? '?'} »${attr(m[1], 'state')?.includes('idden') ? ' (masquée)' : ''} —\n${rows.join('\n') || '(vide)'}${over ? `\n[… ${over} lignes non lues]` : ''}`);
  }
  if (!out.length) throw new StudioError('file', 'Classeur Excel illisible.'); return out.join('\n\n');
}
const READ: Record<string, (b: Buffer) => string> = { '.docx': docxText, '.docm': docxText, '.xlsx': xlsxText, '.xlsm': xlsxText, '.pptx': pptxText };
const OLD: Record<string, string> = { '.doc': '.docx', '.xls': '.xlsx', '.ppt': '.pptx' };
/** Texte d'un document Office, ou rien si ce n'en est pas un. */
export function officeText(ext: string, b: Buffer): string | undefined {
  if (OLD[ext]) throw new StudioError('file', `L’ancien format ${ext} ne peut pas être lu.`, `Ouvrez-le dans Office, puis « Enregistrer sous » au format ${OLD[ext]}.`); return READ[ext]?.(b);
}
