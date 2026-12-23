import { AlignmentType, Bookmark, BorderStyle, Document, ExternalHyperlink, Footer, Header, HeadingLevel, ImageRun, LevelFormat, Packer, PageNumber, Paragraph, ShadingType, TabStopType, Table, TableCell, TableOfContents, TableRow, TextRun, VerticalAlign, WidthType, convertMillimetersToTwip as mm } from 'docx';
import type { Tokens, Token } from 'marked';
import type { Block, DocSpec, QuestionPart, Section } from '../../shared/types';
import { drawDiagram, figureWidth } from './diagrams';
import { accentOf, criterionName, L, marksByCriterion, questionMarks, totalMarks, wantsCover, wantsToc } from './labels';
import { lexer } from './md';
import { latexToOmml } from './omml';

type Opts = { answers: boolean; pages?: Record<string, number>; png: (svg: string, w: number, h: number) => Promise<Buffer>; image: (p: string) => { data: Buffer; type: 'png' | 'jpg' | 'gif'; width: number; height: number } | undefined };
const W = 174; // largeur utile, en mm
const none = { style: BorderStyle.NONE, size: 0, color: 'auto' };
const noBorders = { top: none, bottom: none, left: none, right: none, insideHorizontal: none, insideVertical: none };
const HEAD = 'Segoe UI Semibold', SANS = 'Segoe UI', SERIF = 'Cambria';

function inline(ts: Token[] | undefined, st: any = {}): any[] {
  const out: any[] = [];
  for (const t of ts ?? []) {
    const x = t as any;
    if (t.type === 'strong') out.push(...inline(x.tokens, { ...st, bold: true }));
    else if (t.type === 'em') out.push(...inline(x.tokens, { ...st, italics: true }));
    else if (t.type === 'del') out.push(...inline(x.tokens, { ...st, strike: true }));
    else if (t.type === 'codespan') out.push(new TextRun({ ...st, text: x.text, font: 'Consolas' }));
    else if (t.type === 'br') out.push(new TextRun({ break: 1 }));
    else if (t.type === 'mathInline' && st.color && /^[a-z]$/i.test(x.text.trim())) out.push(new TextRun({ ...st, text: x.text.trim(), italics: true }));
    else if (t.type === 'mathInline' || t.type === 'mathBlock') { try { out.push(latexToOmml(x.text, false, st.color)); } catch { out.push(new TextRun({ ...st, text: x.text, color: 'B3261E' })); } }
    else if (t.type === 'link' && /^(https?|mailto):/i.test(x.href)) out.push(new ExternalHyperlink({ link: x.href, children: inline(x.tokens, { ...st, style: 'Hyperlink' }) }));
    else if (x.tokens) out.push(...inline(x.tokens, st));
    else out.push(new TextRun({ ...st, text: String(x.text ?? x.raw ?? '').replace(/&(amp|lt|gt|quot|#39);/g, (_: string, e: string) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" })[e]!) }));
  }
  return out;
}
let listNo = 0;
function md(s: string | undefined, p: any = {}, st: any = {}): any[] {
  const out: any[] = [];
  const list = (l: Tokens.List, level: number, inst: number) => { for (const it of l.items) { let first = true; for (const t of it.tokens) { if (t.type === 'list') list(t as Tokens.List, level + 1, ++listNo); else { out.push(new Paragraph({ ...p, spacing: { after: 60 }, ...(first ? { numbering: { reference: l.ordered ? 'num' : 'puce', level: Math.min(level, 2), instance: inst } } : { indent: { left: 360 * (level + 1) } }), children: inline((t as any).tokens ?? [t], st) })); first = false; } } } };
  for (const t of lexer.lexer(s ?? '')) {
    const x = t as any;
    if (t.type === 'space') continue;
    if (t.type === 'list') list(t as Tokens.List, 0, ++listNo);
    else if (t.type === 'mathBlock') { try { out.push(new Paragraph({ ...p, spacing: { before: 80, after: 120 }, children: [latexToOmml(x.text, true)] })); } catch { out.push(new Paragraph({ children: [new TextRun(x.text)] })); } }
    else if (t.type === 'table') out.push(table(x.header.map((h: any) => inline(h.tokens, { bold: true, color: 'FFFFFF', font: SANS, size: 18 })), x.rows.map((r: any[]) => r.map(c => inline(c.tokens, { font: SANS, size: 18 }))), '33475B'), new Paragraph({ children: [] }));
    else if (t.type === 'code') out.push(...x.text.split('\n').map((l: string) => new Paragraph({ ...p, spacing: { after: 0 }, shading: { type: ShadingType.CLEAR, fill: 'F4F6F8' }, children: [new TextRun({ text: l, font: 'Consolas', size: 18 })] })));
    else if (t.type === 'heading') out.push(new Paragraph({ ...p, spacing: { before: 160, after: 80 }, keepNext: true, children: inline(x.tokens, { ...st, bold: true, font: HEAD }) }));
    else if (t.type === 'blockquote') out.push(...md(x.text, { ...p, indent: { left: 340 } }, { ...st, italics: true }));
    else out.push(new Paragraph({ ...p, children: inline(x.tokens ?? [t], st) }));
  }
  return out;
}
function table(head: any[][], rows: any[][][], fill: string, widths?: number[]) {
  const n = Math.max(1, head.length), w = (widths ?? head.map(() => W / n)).map(x => mm(x)), line = { style: BorderStyle.SINGLE, size: 4, color: 'D3DBE1' };
  const cell = (c: any[], i: number, h: boolean, odd: boolean) => new TableCell({ width: { size: w[i], type: WidthType.DXA }, margins: { top: 70, bottom: 70, left: 110, right: 110 }, borders: { top: none, left: none, right: none, bottom: line }, shading: h ? { type: ShadingType.CLEAR, fill } : odd ? { type: ShadingType.CLEAR, fill: 'F6F8FA' } : undefined, children: [new Paragraph({ spacing: { after: 0 }, children: c })] });
  return new Table({ width: { size: mm(W), type: WidthType.DXA }, columnWidths: w, borders: noBorders, rows: [new TableRow({ tableHeader: true, cantSplit: true, children: head.map((c, i) => cell(c, i, true, false)) }), ...rows.map((r, k) => new TableRow({ cantSplit: true, children: head.map((_, i) => cell(r[i] ?? [], i, false, k % 2 === 1)) }))] });
}
const flat = (s: string, st: any = {}) => lexer.lexer(s ?? '').flatMap(t => inline((t as any).tokens ?? [t], st));

export async function renderDocx(spec: DocSpec, o: Opts): Promise<Buffer> {
  const t = L[spec.lang], a = accentOf(spec).slice(1).toUpperCase(); let fig = 0, tab = 0, qn = 0; listNo = 0;
  const cap = (n: string, c?: string, align: any = AlignmentType.CENTER, keep = false) => new Paragraph({ alignment: align, keepNext: keep, spacing: { before: 60, after: keep ? 80 : 200 }, children: [new TextRun({ text: n + (c ? ' — ' : ''), font: SANS, size: 17, color: '5B6874' }), ...flat(c ?? '', { font: SANS, size: 17, color: '5B6874' })] });
  const lines = (n?: number) => (n && !o.answers ? Array.from({ length: Math.min(40, Math.round(n)) }, () => new Paragraph({ spacing: { before: 0, after: 0, line: 460, lineRule: 'exact' as any }, border: { bottom: { style: BorderStyle.SINGLE, size: 4, color: 'B4BFC8', space: 1 }, between: { style: BorderStyle.SINGLE, size: 4, color: 'B4BFC8', space: 1 } }, children: [] })) : []);
  const box = (kids: any[], fill: string, bar: string) => [new Table({ width: { size: mm(W), type: WidthType.DXA }, columnWidths: [mm(W)], borders: noBorders, rows: [new TableRow({ children: [new TableCell({ width: { size: mm(W), type: WidthType.DXA }, shading: { type: ShadingType.CLEAR, fill }, margins: { top: 120, bottom: 90, left: 200, right: 200 }, borders: { top: none, right: none, bottom: none, left: { style: BorderStyle.SINGLE, size: 18, color: bar } }, children: kids.length ? kids : [new Paragraph('')] })] })] }), new Paragraph({ spacing: { after: 80 }, children: [] })];
  const ans = (x: { answer?: string; marking?: string }) => (o.answers && (x.answer || x.marking) ? box([...(x.answer ? [new Paragraph({ spacing: { after: 40 }, keepNext: true, children: [new TextRun({ text: t.answer, bold: true, font: SANS, size: 18, color: '24694C' })] }), ...md(x.answer)] : []), ...(x.marking ? [new Paragraph({ children: [new TextRun({ text: `${t.marking} : `, bold: true, font: SANS, size: 18, color: '24694C' }), ...flat(x.marking, { font: SANS, size: 18 })] })] : [])], 'EEF6F1', '2F7D5B') : []);
  const right = [{ type: TabStopType.RIGHT, position: mm(W) }];
  const picture = (data: Buffer, type: any, w: number, h: number, pct: number) => { const pw = Math.round(((W / 25.4) * 96 * pct) / 100); return new Paragraph({ alignment: AlignmentType.CENTER, keepNext: true, spacing: { before: 120, after: 40 }, children: [new ImageRun({ type, data, transformation: { width: pw, height: Math.round((pw * h) / w) } } as any)] }); };
  const part = (p: QuestionPart, i: number) => { const [first, ...rest] = lexer.lexer(p.text ?? ''); const para = first && first.type === 'paragraph';
    return [new Paragraph({ tabStops: right, indent: { left: 400, hanging: 400 }, spacing: { before: 120, after: 60 }, keepNext: !!p.lines, children: [new TextRun({ text: `${(p.label ?? 'abcdefghijklmnopqrstuvwxyz'[i % 26]).replace(/[).]\s*$/, '')})  `, bold: true, color: a, font: SANS }), ...(para ? inline((first as any).tokens) : []), ...(p.marks ? [new TextRun({ text: `\t${t.marks(p.marks)}`, font: SANS, size: 17, color: '4A5763' })] : [])] }), ...(para ? (rest.length ? md(rest.map(r => r.raw).join(''), { indent: { left: 400 } }) : []) : md(p.text, { indent: { left: 400 } })), ...lines(p.lines), ...ans(p)]; };
  const block = async (b: Block, s: Section): Promise<any[]> => {
    switch (b.type) {
      case 'text': return md(b.text);
      case 'formula': { let f: any; try { f = latexToOmml(b.latex, true); } catch { f = new TextRun(b.latex); } return [new Paragraph({ spacing: { before: 120, after: 140 }, children: [f] }), ...(b.caption ? [cap(b.caption)] : [])]; }
      case 'table': return [...(b.caption ? [cap(`${t.tab} ${++tab}`, b.caption, AlignmentType.LEFT, true)] : []), table(b.headers.map(h => flat(h, { bold: true, color: 'FFFFFF', font: SANS, size: 18 })), b.rows.map(r => b.headers.map((_, i) => flat(String(r[i] ?? ''), { font: SANS, size: 18 }))), a), new Paragraph({ spacing: { after: 100 }, children: [] })];
      case 'diagram': { try { const d = drawDiagram(b.diagram, '#' + a); const png = await o.png(d.svg, d.width * 2.5, d.height * 2.5); return [picture(png, 'png', d.width, d.height, figureWidth(d, b.width)), ...(b.caption ? [cap(`${t.fig} ${++fig}`, b.caption)] : [])]; } catch (e: any) { return [new Paragraph({ children: [new TextRun({ text: e.message, color: 'B3261E' })] })]; } }
      case 'image': { const i = o.image(b.path); return i ? [picture(i.data, i.type, i.width, i.height, Math.min(100, Math.max(10, b.width ?? 70))), ...(b.caption ? [cap(`${t.fig} ${++fig}`, b.caption)] : [])] : []; }
      case 'callout': { const c = ({ definition: a, exemple: '2F7D5B', astuce: '8A5A9E', attention: 'B3432E', info: '3B6F8F' } as any)[b.style] ?? a; return box([new Paragraph({ keepNext: true, spacing: { after: 40 }, children: [new TextRun({ text: b.title || t.callout[b.style] || '', bold: true, font: SANS, size: 19, color: c })] }), ...md(b.text)], 'F5F7F9', c); }
      case 'question': { const c = b.criterion ?? s.criterion, m = questionMarks(b); return [new Paragraph({ tabStops: right, keepNext: true, spacing: { before: 260, after: 70 }, children: [new TextRun({ text: `${t.exercise} ${++qn}`, bold: true, font: HEAD, size: 23 }), ...(c ? [new TextRun({ text: `   ${t.criterion} ${c}`, bold: true, font: SANS, size: 17, color: a })] : []), ...(m ? [new TextRun({ text: `\t${t.marks(m)}`, font: SANS, size: 18, color: '4A5763' })] : [])] }), ...md(b.text), ...lines(b.lines), ...ans(b), ...(b.parts ?? []).flatMap(part)]; }
      case 'pagebreak': return [new Paragraph({ pageBreakBefore: true, children: [] })];
      default: return [];
    }
  };
  const total = spec.totalMarks ?? totalMarks(spec), crit = marksByCriterion(spec), kind = t.kinds[spec.kind];
  const lm = spec.logo && /^data:image\/(png|jpe?g|gif);base64,(.+)$/.exec(spec.logo); const ld = lm ? Buffer.from(lm[2], 'base64') : undefined, ls = ld && imageSize(ld);
  const logo = ld && ls ? [new ImageRun({ type: lm![1] === 'png' ? 'png' : lm![1] === 'gif' ? 'gif' : 'jpg', data: ld, transformation: { height: 58, width: Math.min(230, Math.round((58 * ls.width) / ls.height)) } } as any)] : [];
  const kids: any[] = [];
  if (wantsCover(spec)) {
    const cells = ([[t.subject, spec.subject], [t.level, spec.level], [t.duration, spec.duration], [t.total, total ? t.marks(total) : ''], [t.date, spec.date], [t.by, spec.author]] as [string, string | undefined][]).filter(x => x[1]);
    const rows: TableRow[] = []; for (let i = 0; i < cells.length; i += 3) rows.push(new TableRow({ children: [0, 1, 2].map(j => { const c = cells[i + j]; return new TableCell({ width: { size: mm(W / 3), type: WidthType.DXA }, margins: { top: 120, bottom: 120 }, children: [new Paragraph({ spacing: { after: 20 }, children: [new TextRun({ text: c?.[0] ?? '', font: SANS, size: 17, color: '6B7785' })] }), new Paragraph({ spacing: { after: 0 }, children: [new TextRun({ text: c?.[1] ?? '', bold: true, font: SANS, size: 22 })] })] }); }) }));
    kids.push(new Paragraph({ tabStops: right, spacing: { after: 2600 }, children: [...logo, new TextRun({ text: `\t${spec.school ?? ''}`, font: SANS, size: 20, color: '4A5763' })] }),
      new Paragraph({ spacing: { after: 120 }, children: [new TextRun({ text: kind, bold: true, font: SANS, size: 23, color: a })] }),
      new Paragraph({ spacing: { after: 200, line: 240 }, border: { left: { style: BorderStyle.SINGLE, size: 36, color: a, space: 14 } }, children: [new TextRun({ text: spec.title, bold: true, font: HEAD, size: 66, color: '14202B' })] }),
      ...(spec.subtitle ? [new Paragraph({ children: [new TextRun({ text: spec.subtitle, size: 28, color: '445160' })] })] : []),
      ...(o.answers ? [new Paragraph({ spacing: { before: 200 }, shading: { type: ShadingType.CLEAR, fill: a }, children: [new TextRun({ text: ` ${t.answerOf} · ${t.confidential} `, bold: true, color: 'FFFFFF', font: SANS })] })] : []),
      new Paragraph({ spacing: { before: 1800 }, children: [] }), ...(rows.length ? [new Table({ width: { size: mm(W), type: WidthType.DXA }, columnWidths: [1, 2, 3].map(() => mm(W / 3)), borders: { ...noBorders, top: { style: BorderStyle.SINGLE, size: 6, color: 'B9C3CC' } }, rows })] : []),
      ...(spec.kind === 'myp' && !o.answers ? [t.name, t.cls].map(x => new Paragraph({ spacing: { before: 420, after: 0 }, tabStops: [{ type: TabStopType.RIGHT, position: mm(W), leader: 'underscore' as any }], children: [new TextRun({ text: `${x} \t`, font: SANS, size: 19, color: '4A5763' })] })) : []));
  }
  if (wantsToc(spec)) kids.push(new Paragraph({ pageBreakBefore: wantsCover(spec), spacing: { after: 240 }, children: [new TextRun({ text: t.toc, bold: true, font: HEAD, size: 38 })] }),
    new TableOfContents(t.toc, { hyperlink: true, headingStyleRange: '1-2', cachedEntries: spec.sections.map(s => ({ title: s.title, level: s.level ?? 1, href: `sec_${s.id}`, page: o.pages?.[s.id] })) } as any));
  const breakBefore = kids.length > 0; let first = true; const lead = (x: any) => { const p = first && breakBefore ? { pageBreakBefore: true } : {}; first = false; return { ...x, ...p }; };
  if (!wantsCover(spec)) { if (logo.length) kids.push(new Paragraph({ children: logo })); kids.push(new Paragraph({ children: [new TextRun({ text: [kind, spec.subject, spec.level, o.answers ? t.answerOf : ''].filter(Boolean).join(' · '), bold: true, font: SANS, size: 19, color: a })] }), new Paragraph({ spacing: { after: 160 }, children: [new TextRun({ text: spec.title, bold: true, font: HEAD, size: 44 })] }), ...(spec.subtitle ? [new Paragraph({ children: [new TextRun({ text: spec.subtitle, color: '445160' })] })] : [])); }
  if (crit.size) kids.push(new Paragraph(lead({ keepNext: true, spacing: { after: 100 }, children: [new TextRun({ text: t.assessed, bold: true, font: HEAD, size: 26 })] })), table([t.criterion, '', t.points, t.level8].map(h => [new TextRun({ text: h, bold: true, color: 'FFFFFF', font: SANS, size: 18 })]), [...crit].map(([c, n]) => [c, criterionName(spec, c), String(n), '/ 8'].map((x, i) => [new TextRun({ text: x, bold: i === 0, font: SANS, size: 18 })])), a, [20, 104, 20, 30]), new Paragraph({ spacing: { after: 160 }, children: [] }));
  if (spec.instructions?.length) kids.push(new Paragraph(lead({ keepNext: true, spacing: { after: 80 }, children: [new TextRun({ text: t.instr, bold: true, font: HEAD, size: 24 })] })), ...spec.instructions.map(i => new Paragraph({ numbering: { reference: 'puce', level: 0 }, spacing: { after: 60 }, children: flat(i) })));
  let si = 0;
  for (const s of spec.sections) {
    const l1 = (s.level ?? 1) === 1;
    kids.push(new Paragraph(lead({ heading: l1 ? HeadingLevel.HEADING_1 : HeadingLevel.HEADING_2, ...(spec.kind === 'manuel' && l1 && si > 0 ? { pageBreakBefore: true } : {}), children: [new Bookmark({ id: `sec_${s.id}`, children: [new TextRun(s.title)] })] }))); si++;
    for (const b of s.blocks) kids.push(...await block(b, s));
  }
  const small = { font: SANS, size: 16, color: '6B7785' }, bullets = ['•', '–', '•'];
  const doc = new Document({
    title: spec.title, creator: spec.author || spec.school || 'Agent Studio', description: kind,
    styles: { default: { document: { run: { font: SERIF, size: 22, color: '1C2733', language: { value: spec.lang === 'fr' ? 'fr-FR' : 'en-GB' } }, paragraph: { spacing: { after: 130, line: 288 } } }, heading1: { run: { font: HEAD, size: 36, color: '14202B', bold: true }, paragraph: { spacing: { before: 320, after: 200 }, border: { bottom: { style: BorderStyle.SINGLE, size: 12, color: a, space: 4 } }, keepNext: true } }, heading2: { run: { font: HEAD, size: 27, color: '14202B', bold: true }, paragraph: { spacing: { before: 280, after: 110 }, keepNext: true } } } },
    numbering: { config: [{ reference: 'puce', levels: [0, 1, 2].map(level => ({ level, format: LevelFormat.BULLET, text: bullets[level], alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 360 * (level + 1), hanging: 240 } }, run: { color: a } } })) }, { reference: 'num', levels: [0, 1, 2].map(level => ({ level, format: level === 1 ? LevelFormat.LOWER_LETTER : LevelFormat.DECIMAL, text: `%${level + 1}.`, alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 360 * (level + 1), hanging: 320 } }, run: { color: a, bold: true } } })) }] },
    sections: [{ properties: { titlePage: wantsCover(spec), page: { size: { width: mm(210), height: mm(297) }, margin: { top: mm(21), bottom: mm(20), left: mm(18), right: mm(18), header: mm(9), footer: mm(9) } } },
      headers: { first: new Header({ children: [new Paragraph('')] }), default: new Header({ children: [new Paragraph({ alignment: AlignmentType.RIGHT, children: [new TextRun({ ...small, text: [spec.school, spec.subject].filter(Boolean).join(' · ') })] })] }) },
      footers: { first: new Footer({ children: [new Paragraph('')] }), default: new Footer({ children: [new Paragraph({ tabStops: right, children: [new TextRun({ ...small, text: [spec.title, o.answers ? t.answerOf : ''].filter(Boolean).join(' — ') }), new TextRun({ ...small, children: ['\t', PageNumber.CURRENT, ' / ', PageNumber.TOTAL_PAGES] })] })] }) }, children: kids }],
  });
  void VerticalAlign; return Packer.toBuffer(doc);
}

export function imageSize(b: Buffer): { width: number; height: number; type: 'png' | 'jpg' | 'gif' } | undefined {
  if (b.readUInt32BE(0) === 0x89504e47) return { width: b.readUInt32BE(16), height: b.readUInt32BE(20), type: 'png' };
  if (b.toString('latin1', 0, 3) === 'GIF') return { width: b.readUInt16LE(6), height: b.readUInt16LE(8), type: 'gif' };
  if (b[0] === 0xff && b[1] === 0xd8) for (let i = 2; i + 9 < b.length;) { if (b[i] !== 0xff) { i++; continue; } const m = b[i + 1]; if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return { height: b.readUInt16BE(i + 5), width: b.readUInt16BE(i + 7), type: 'jpg' }; i += 2 + b.readUInt16BE(i + 2); }
  return undefined;
}
