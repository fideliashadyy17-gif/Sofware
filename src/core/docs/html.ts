import type { Block, DocSpec, DocTarget, QuestionPart, Section } from '../../shared/types';
import { FONT_CSS, KATEX_CSS } from './assets.generated';
import { drawDiagram, figureWidth } from './diagrams';
import { accentOf, criterionName, L, marksByCriterion, questionMarks, totalMarks, wantsCover, wantsToc } from './labels';
import { esc, math, mdToHtml } from './md';

export interface RenderOpts { answers: boolean; pages?: Record<string, number>; image: (p: string) => string | undefined; onIssue?: (where: string, msg: string) => void; screen?: boolean; /** N'affiche que ces éléments, avec leur vrai numéro. */ only?: DocTarget[] }
const cssStr = (s: string) => s.replace(/[\\"\n<>]/g, ' ');

const css = (a: string, foot: string, kind: string) => `
@page{size:A4;margin:21mm 18mm 20mm;@bottom-left{content:"${cssStr(foot)}";font:500 8pt Hanken;color:#6b7785}@bottom-right{content:counter(page) " / " counter(pages);font:600 8pt Hanken;color:#3b4754}@top-right{content:"${cssStr(kind)}";font:500 8pt Hanken;color:#8a949e}}
@page couv{margin:0;@bottom-left{content:none}@bottom-right{content:none}@top-right{content:none}}
*{box-sizing:border-box}html{-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{margin:0;font:10.6pt/1.55 SourceSerif,Georgia,serif;color:#1c2733;--a:${a};hyphens:auto;font-variant-numeric:lining-nums}
h1,h2,h3{font-family:Bricolage,sans-serif;line-height:1.18;break-after:avoid;color:#14202b;hyphens:none;text-wrap:balance}
h2{font-size:19pt;font-weight:680;margin:0 0 5mm;padding-bottom:2.4mm;border-bottom:1.6pt solid var(--a);letter-spacing:-.01em}
h3{font-size:13.5pt;font-weight:650;margin:7mm 0 2.5mm}
p{margin:0 0 2.8mm;orphans:3;widows:3}ul,ol{margin:0 0 3mm;padding-left:6mm}li{margin-bottom:1mm}li::marker{color:var(--a);font-family:Hanken;font-weight:600}
a{color:var(--a);text-decoration:none}code{font:9pt "Cascadia Mono",Consolas,monospace;background:#f0f3f5;padding:.2mm 1.2mm;border-radius:1mm}pre{background:#f4f6f8;padding:3.5mm;border-radius:1.5mm;white-space:pre-wrap;break-inside:avoid;margin:0 0 4mm}pre code{background:none;padding:0}
blockquote{margin:0 0 3mm;padding-left:4mm;border-left:.8mm solid var(--a);color:#3b4754;font-style:italic}
section.s{margin-bottom:9mm}.doc-manuel section.l1:not(:first-of-type){break-before:page}
.couv{page:couv;height:297mm;padding:24mm 22mm 20mm;display:flex;flex-direction:column;break-after:page;position:relative;overflow:hidden;background:#fff}
.couv:before{content:"";position:absolute;inset:0 auto 0 0;width:8mm;background:var(--a)}
.couv .top{display:flex;justify-content:space-between;align-items:center;font:600 10pt Hanken;color:#4a5763;min-height:18mm}.couv .top img{max-height:20mm;max-width:60mm;object-fit:contain}
.couv .k{margin-top:40mm;font:650 11pt Hanken;color:var(--a)}
.couv h1{font-size:36pt;font-weight:700;letter-spacing:-.025em;margin:3mm 0 4mm;line-height:1.06;max-width:155mm;overflow-wrap:anywhere}
.couv .sub{font-size:14pt;line-height:1.4;color:#445160;max-width:135mm;margin:0}
.couv dl{display:grid;grid-template-columns:repeat(3,1fr);gap:6mm 8mm;margin:auto 0 0;padding-top:6mm;border-top:.6pt solid #b9c3cc}.couv dt{font:500 8.5pt Hanken;color:#6b7785}.couv dd{margin:.6mm 0 0;font:650 11.5pt Hanken}
.couv .id{display:grid;grid-template-columns:2fr 1fr;gap:8mm;margin-top:11mm;font:500 9pt Hanken;color:#4a5763}.couv .id div{border-bottom:.6pt solid #44515d;height:12mm}
.badge{display:inline-block;background:var(--a);color:#fff;font:650 10pt Hanken;padding:1.4mm 3.6mm;border-radius:1mm;margin-top:6mm}
.toc{break-after:page}.toc a{display:flex;align-items:baseline;gap:2mm;color:#1c2733;font:560 11pt/1.4 Hanken;padding:2mm 0}.toc a.l2{padding:.8mm 0 .8mm 7mm;font-weight:400;font-size:10pt;color:#445160}.toc a i{flex:1;border-bottom:1px dotted #a9b4be;transform:translateY(-1mm)}.toc b{font-weight:600;min-width:7mm;text-align:right}
table{width:100%;border-collapse:collapse;font:9.4pt/1.4 Hanken;margin:0}th{background:var(--a);color:#fff;text-align:left;font-weight:620;padding:2mm 2.6mm}td{padding:1.9mm 2.6mm;border-bottom:.5pt solid #d3dbe1;vertical-align:top}tbody tr:nth-child(even) td{background:#f6f8fa}tr{break-inside:avoid}thead{display:table-header-group}
table p{margin:0}figure{margin:4mm 0 5mm;break-inside:avoid;text-align:center}figure svg,figure img{max-width:100%;height:auto}figcaption{font:500 8.8pt Hanken;color:#5b6874;margin-top:2mm;text-align:center}figure.t{text-align:left}figure.t figcaption{margin:0 0 2mm;text-align:left}
.formula{margin:3.5mm 0;break-inside:avoid}.katex{font-size:1.08em}.katex-display{margin:2.5mm 0;overflow:visible}
.call{margin:4mm 0 5mm;padding:3.6mm 4.6mm;background:color-mix(in srgb,var(--c) 7%,#fff);border-radius:1.6mm;break-inside:avoid}.call>b{display:block;font:680 9.6pt Hanken;color:var(--c);margin-bottom:1mm}.call p:last-child,.ans p:last-child,.q p:last-child{margin-bottom:0}
.instr{border:.8pt solid #b9c3cc;border-radius:1.6mm;padding:4mm 5mm;margin-bottom:7mm}.instr h3{margin:0 0 2mm;font-size:11.5pt}.instr ul{margin:0}
.q{margin:0 0 7mm}.qh{display:flex;align-items:baseline;gap:3mm;margin-bottom:1.6mm;break-after:avoid;font-family:Hanken}.qh b{font:680 11pt Bricolage;color:#14202b}.qh .c{font-size:8.6pt;font-weight:620;color:var(--a);border:.7pt solid var(--a);border-radius:1mm;padding:.2mm 1.8mm}.qh .m{margin-left:auto;font-size:9pt;font-weight:600;color:#4a5763;white-space:nowrap}
.part{display:grid;grid-template-columns:7mm 1fr auto;gap:1mm 1.5mm;margin:3mm 0 0}.part>b{font:650 10pt Hanken;color:var(--a);line-height:1.62}.part .m{font:600 8.8pt/1.9 Hanken;color:#4a5763;padding-left:3mm;white-space:nowrap}.part>.w{grid-column:2/4}
.lines{padding-top:1.5mm}.lines i{display:block;height:8.2mm;border-bottom:.5pt solid #b4bfc8}
.ans{margin:2.4mm 0 0;padding:2.6mm 4mm;background:#eef6f1;border-radius:1.4mm;color:#17402f}.ans b.h{font:680 9pt Hanken;color:#24694c;margin-right:1.5mm}.ans .bar{font:500 9pt/1.45 Hanken;margin-top:1.4mm;color:#3e6654}
.crit{margin-bottom:8mm;break-inside:avoid}.crit td:last-child,.crit th:last-child{width:32mm}.crit td:nth-child(3),.crit th:nth-child(3){text-align:right;width:20mm}
.math-err{color:#b3261e}`;

const screenCss = `
html{background:#d9dee3}body{padding:24px 0;display:flex;flex-direction:column;align-items:center;gap:22px}
.sheet{background:#fff;width:210mm;padding:20mm 18mm;box-shadow:0 1px 2px #0002,0 12px 32px #0f1c2a1f;border-radius:2px}.couv{width:210mm;box-shadow:0 12px 32px #0f1c2a1f}
[data-sel]{cursor:pointer;outline:2px solid transparent;outline-offset:7px;border-radius:3px;transition:outline-color .15s,background .15s}[data-sel]:hover{outline-color:color-mix(in srgb,var(--a) 38%,transparent)}[data-sel].on{outline-color:var(--a);background:color-mix(in srgb,var(--a) 6%,transparent)}
[data-sel]:focus-visible{outline-color:var(--a)}.pick{background:color-mix(in srgb,var(--a) 9%,transparent);box-shadow:0 0 0 7px color-mix(in srgb,var(--a) 9%,transparent);border-radius:2px}[data-k]{display:flow-root}`;

export function renderHtml(spec: DocSpec, o: RenderOpts): string {
  const t = L[spec.lang], a = accentOf(spec); let where = '', fig = 0, tab = 0, qn = 0;
  const issue = (m: string) => o.onIssue?.(where, m);
  const md = (s?: string) => mdToHtml(s ?? '', issue), inl = (s?: string) => { const h = md(s).trim(); return /^<p>[\s\S]*<\/p>$/.test(h) && h.indexOf('<p>', 3) < 0 ? h.slice(3, -4) : h; };
  const lines = (n?: number) => (n && !o.answers ? `<div class="lines">${'<i></i>'.repeat(Math.min(40, Math.max(0, Math.round(n))))}</div>` : '');
  const ans = (x: { answer?: string; marking?: string }) => (o.answers && (x.answer || x.marking) ? `<div class="ans">${x.answer ? md(x.answer).replace(/^(<p>)?/, (m) => `${m}<b class="h">${t.answer}</b>`) : ''}${x.marking ? `<div class="bar"><b class="h">${t.marking}</b>${inl(x.marking)}</div>` : ''}</div>` : '');
  const cap = (n: string, c?: string) => `<figcaption>${n}${c ? ` — ${inl(c)}` : ''}</figcaption>`;
  const part = (p: QuestionPart, i: number) => `<div class="part"${o.screen ? ` data-p="${i}"` : ''}><b>${esc((p.label ?? 'abcdefghijklmnopqrstuvwxyz'[i % 26]).replace(/[).]\s*$/, ''))})</b><div>${md(p.text)}</div><span class="m">${p.marks ? t.marks(p.marks) : ''}</span><div class="w">${lines(p.lines)}${ans(p)}</div></div>`;
  const block = (b: Block, s: Section): string => {
    switch (b.type) {
      case 'text': return md(b.text);
      case 'formula': return `<div class="formula">${math(b.latex, true, issue)}${b.caption ? `<figcaption>${inl(b.caption)}</figcaption>` : ''}</div>`;
      case 'table': return `<figure class="t">${b.caption ? cap(`${t.tab} ${++tab}`, b.caption) : ''}<table><thead><tr>${b.headers.map(h => `<th>${inl(h)}</th>`).join('')}</tr></thead><tbody>${b.rows.map(r => `<tr>${b.headers.map((_, i) => `<td>${inl(String(r[i] ?? ''))}</td>`).join('')}</tr>`).join('')}</tbody></table></figure>`;
      case 'diagram': try { const d = drawDiagram(b.diagram, a); const w = figureWidth(d, b.width); return `<figure><div style="width:${w}%;margin:auto">${d.svg}</div>${b.caption ? cap(`${t.fig} ${++fig}`, b.caption) : ''}</figure>`; } catch (e: any) { issue(e.message); return `<p class="math-err">${esc(e.message)}</p>`; }
      case 'image': { const src = o.image(b.path); if (!src) { issue(`Image introuvable : ${b.path}`); return `<p class="math-err">${esc(b.path)}</p>`; } return `<figure><img src="${src}" style="width:${Math.min(100, Math.max(10, b.width ?? 70))}%" alt="${esc(b.caption ?? '')}">${b.caption ? cap(`${t.fig} ${++fig}`, b.caption) : ''}</figure>`; }
      case 'callout': return `<div class="call" style="--c:${({ definition: a, exemple: '#2f7d5b', astuce: '#8a5a9e', attention: '#b3432e', info: '#3b6f8f' })[b.style] ?? a}"><b>${esc(b.title || t.callout[b.style] || '')}</b>${md(b.text)}</div>`;
      case 'question': { const some = o.only?.filter(x => x.section === s.id && x.block === s.blocks.indexOf(b) && x.part !== undefined).map(x => x.part!), c = b.criterion ?? s.criterion, m = questionMarks(b); return `<div class="q"><div class="qh"><b>${t.exercise} ${++qn}</b>${c ? `<span class="c">${t.criterion} ${c}</span>` : ''}<span class="m">${m ? t.marks(m) : ''}</span></div>${md(b.text)}${lines(b.lines)}${ans(b)}${(b.parts ?? []).map((p, i) => (some?.length && !some.includes(i) ? '' : part(p, i))).join('')}</div>`; }
      case 'pagebreak': return '<div style="break-after:page"></div>';
      default: issue(`Bloc inconnu : ${(b as any).type}`); return '';
    }
  };
  const total = spec.totalMarks ?? totalMarks(spec), crit = marksByCriterion(spec), kind = t.kinds[spec.kind];
  const logo = spec.logo ? `<img src="${esc(spec.logo)}" alt="">` : '<span></span>';
  const cells = ([[t.subject, spec.subject], [t.level, spec.level], [t.duration, spec.duration], [t.total, total ? t.marks(total) : ''], [t.date, spec.date], [t.by, spec.author]] as [string, string | undefined][]).filter(x => x[1]);
  const cover = !wantsCover(spec) ? '' : `<div class="couv"><div class="top">${logo}<span>${esc(spec.school ?? '')}</span></div><div class="k">${kind}</div><h1>${esc(spec.title)}</h1>${spec.subtitle ? `<p class="sub">${esc(spec.subtitle)}</p>` : ''}${o.answers ? `<div><span class="badge">${t.answerOf} · ${t.confidential}</span></div>` : ''}<dl>${cells.map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v!)}</dd></div>`).join('')}</dl>${spec.kind === 'myp' && !o.answers ? `<div class="id"><div>${t.name}</div><div>${t.cls}</div></div>` : ''}</div>`;
  const toc = !wantsToc(spec) ? '' : `<div class="toc sheet"><h2>${t.toc}</h2>${spec.sections.map(s => `<a class="l${s.level ?? 1}" href="#${esc(s.id)}"><span>${esc(s.title)}</span><i></i><b>${o.pages?.[s.id] ?? (o.screen ? '' : '00')}</b></a>`).join('')}</div>`;
  const head = `${!wantsCover(spec) ? `<header style="margin-bottom:8mm;display:flex;justify-content:space-between;gap:8mm;align-items:flex-start"><div><div style="font:650 9.5pt Hanken;color:${a}">${kind}${[spec.subject, spec.level].filter(Boolean).map(x => ` · ${esc(x!)}`).join('')}${o.answers ? ` · ${t.answerOf}` : ''}</div><h1 style="font-size:24pt;margin:1mm 0 1mm;letter-spacing:-.02em">${esc(spec.title)}</h1>${spec.subtitle ? `<p style="color:#445160;margin:0">${esc(spec.subtitle)}</p>` : ''}</div>${spec.logo ? `<img src="${esc(spec.logo)}" alt="" style="max-height:16mm;max-width:40mm">` : ''}</header>` : ''}`
    + (crit.size ? `<div class="crit"><h3 style="margin-top:0">${t.assessed}</h3><table><thead><tr><th>${t.criterion}</th><th></th><th>${t.points}</th><th>${t.level8}</th></tr></thead><tbody>${[...crit].map(([c, n]) => `<tr><td><b>${c}</b></td><td>${esc(criterionName(spec, c))}</td><td>${n}</td><td style="text-align:right">/ 8</td></tr>`).join('')}</tbody></table></div>` : '')
    + (spec.instructions?.length ? `<div class="instr"><h3>${t.instr}</h3><ul>${spec.instructions.map(i => `<li>${inl(i)}</li>`).join('')}</ul></div>` : '');
  const kept = (s: Section, k: number) => !o.only || o.only.some(x => x.section === s.id && x.block === k), wrap = (h: string, s: Section, k: number) => (!kept(s, k) ? '' : o.screen ? `<div data-k="${k}" data-t="${s.blocks[k].type}">${h}</div>` : h);
  if (o.only) return `<!doctype html><html lang="${spec.lang}"><head><meta charset="utf-8"><style>${FONT_CSS}${KATEX_CSS}${css(a, '', '')}html{background:#fff}body{padding:16px 20px 2px}</style></head><body class="doc-${spec.kind}">${spec.sections.map(s => s.blocks.map((b, k) => wrap(block(b, s), s, k)).join('')).join('')}</body></html>`;
  const body = spec.sections.map(s => { where = s.title; const h = (s.level ?? 1) === 1 ? 'h2' : 'h3'; return `<section class="s l${s.level ?? 1}" id="${esc(s.id)}"${o.screen ? ` data-sel="${esc(s.id)}" tabindex="0"` : ''}><${h}>${esc(s.title)}</${h}>${s.blocks.map((b, k) => wrap(block(b, s), s, k)).join('\n')}</section>`; }).join('\n');
  return `<!doctype html><html lang="${spec.lang}"><head><meta charset="utf-8"><title>${esc(spec.title)}${o.answers ? ` — ${t.answerOf}` : ''}</title><style>${FONT_CSS}${KATEX_CSS}${css(a, [spec.title, o.answers ? t.answerOf : ''].filter(Boolean).join(' — '), [spec.school, spec.subject].filter(Boolean).join(' · '))}${o.screen ? screenCss : ''}</style></head><body class="doc-${spec.kind}">${cover}${toc}<main class="sheet">${head}${body}</main></body></html>`;
}
