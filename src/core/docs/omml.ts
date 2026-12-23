import katex from 'katex';
import { XmlAttributeComponent, XmlComponent } from 'docx';

class Attr extends XmlAttributeComponent<Record<string, string>> { constructor(a: Record<string, string>) { super(a); (this as any).xmlKeys = Object.fromEntries(Object.keys(a).map(k => [k, k])); } }
export class X extends XmlComponent {
  constructor(tag: string, kids: (X | string)[] = [], attrs?: Record<string, string>) { super(tag); if (attrs) (this as any).root.push(new Attr(attrs)); (this as any).root.push(...kids); }
}
interface Node { tag: string; attrs: Record<string, string>; kids: (Node | string)[] }
const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };
const un = (s: string) => s.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (m, e) => e[0] === '#' ? String.fromCodePoint(e[1] === 'x' ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENT[e] ?? m);

/** Petit analyseur suffisant pour le MathML bien formé produit par KaTeX. */
function parse(xml: string): Node {
  const root: Node = { tag: '#', attrs: {}, kids: [] }, st = [root];
  for (const m of xml.matchAll(/<(\/?)([\w:-]+)((?:\s+[\w:-]+="[^"]*")*)\s*(\/?)>|([^<]+)/g)) {
    if (m[5] !== undefined) { st.at(-1)!.kids.push(un(m[5])); continue; }
    if (m[1]) { st.pop(); continue; }
    const n: Node = { tag: m[2], attrs: Object.fromEntries([...m[3].matchAll(/([\w:-]+)="([^"]*)"/g)].map(a => [a[1], un(a[2])])), kids: [] };
    st.at(-1)!.kids.push(n); if (!m[4]) st.push(n);
  }
  return root;
}
const text = (n: Node | string): string => (typeof n === 'string' ? n : n.kids.map(text).join(''));
const el = (n: Node) => n.kids.filter((k): k is Node => typeof k !== 'string');
/** Couleur du texte environnant (en-tête de tableau blanc sur bleu, par exemple). */
let ink: string | undefined;
/** ℝ, ℕ, ℤ… : Word attend le caractère Unicode. */
const struck = (s: string) => ({ R: 'ℝ', N: 'ℕ', Z: 'ℤ', Q: 'ℚ', C: 'ℂ', P: 'ℙ', H: 'ℍ' } as Record<string, string>)[s] ?? (/^[A-Z]$/.test(s) ? String.fromCodePoint(0x1d538 + s.charCodeAt(0) - 65) : s);
const run = (s: string, plain = false) => new X('m:r', [...(plain ? [new X('m:rPr', [new X('m:sty', [], { 'm:val': 'p' })])] : []), new X('w:rPr', [new X('w:rFonts', [], { 'w:ascii': 'Cambria Math', 'w:hAnsi': 'Cambria Math' }), ...(ink ? [new X('w:color', [], { 'w:val': ink })] : [])]), new X('m:t', [s], { 'xml:space': 'preserve' })]);
const e = (n?: Node, tag = 'm:e') => new X(tag, n ? conv(n) : []);
const NARY = /^[∑∏∫∬∭∮⋃⋂]$/;
const FENCE: Record<string, string> = { '(': ')', '[': ']', '{': '}', '|': '|', '∣': '∣', '⟨': '⟩', '‖': '‖', '∥': '∥', '⌊': '⌋', '⌈': '⌉' };

function seq(ns: Node[]): X[] {
  const out: X[] = [];
  for (let i = 0; i < ns.length; i++) {
    const n = ns[i], op = el(n)[0];
    if (/^m(sub|sup|subsup|under|over|underover)$/.test(n.tag) && op && NARY.test(text(op).trim())) {
      const k = el(n), sub = /sub|under/.test(n.tag) ? k[1] : undefined, sup = n.tag === 'msup' || n.tag === 'mover' ? k[1] : k[2];
      out.push(new X('m:nary', [new X('m:naryPr', [new X('m:chr', [], { 'm:val': text(op).trim() }), new X('m:limLoc', [], { 'm:val': /under|over/.test(n.tag) ? 'undOvr' : 'subSup' }), ...(sub ? [] : [new X('m:subHide', [], { 'm:val': '1' })]), ...(sup ? [] : [new X('m:supHide', [], { 'm:val': '1' })])]), e(sub, 'm:sub'), e(sup, 'm:sup'), new X('m:e', seq(ns.slice(i + 1)))]));
      return out;
    }
    // Parenthèses extensibles : \left( … \right)
    if (n.tag === 'mo' && n.attrs.fence === 'true' && n.attrs.form !== 'postfix') {
      const open = text(n); let depth = 0, j = i;
      for (; j < ns.length; j++) if (ns[j].tag === 'mo' && ns[j].attrs.fence === 'true') { depth += j === i || (ns[j].attrs.form !== 'postfix' && text(ns[j]) in FENCE && FENCE[text(ns[j])] !== text(ns[j])) ? 1 : -1; if (depth === 0) break; }
      if (j < ns.length) { out.push(new X('m:d', [new X('m:dPr', [new X('m:begChr', [], { 'm:val': open }), new X('m:endChr', [], { 'm:val': text(ns[j]) })]), new X('m:e', seq(ns.slice(i + 1, j)))])); i = j; continue; }
    }
    out.push(...conv(n));
  }
  return out;
}
function conv(n: Node): X[] {
  const k = el(n);
  switch (n.tag) {
    case 'annotation': case 'annotation-xml': case 'mphantom': return [];
    case 'semantics': return k[0] ? conv(k[0]) : [];
    case 'mi': { const s = n.attrs.mathvariant === 'double-struck' ? struck(text(n)) : text(n); return s ? [run(s, s.length > 1 || n.attrs.mathvariant === 'normal' || n.attrs.mathvariant === 'double-struck')] : []; }
    case 'mn': case 'mtext': return [run(text(n), true)];
    case 'mo': { const s = text(n).replace(/[\u2061-\u2064]/g, ''); return s ? [run(s)] : []; }
    case 'mspace': return [run(' ')];
    case 'mfrac': return [new X('m:f', [...(n.attrs.linethickness?.startsWith('0') ? [new X('m:fPr', [new X('m:type', [], { 'm:val': 'noBar' })])] : []), e(k[0], 'm:num'), e(k[1], 'm:den')])];
    case 'msqrt': return [new X('m:rad', [new X('m:radPr', [new X('m:degHide', [], { 'm:val': '1' })]), new X('m:deg'), new X('m:e', seq(k))])];
    case 'mroot': return [new X('m:rad', [e(k[1], 'm:deg'), e(k[0])])];
    case 'msup': return [new X('m:sSup', [e(k[0]), e(k[1], 'm:sup')])];
    case 'msub': return [new X('m:sSub', [e(k[0]), e(k[1], 'm:sub')])];
    case 'msubsup': return [new X('m:sSubSup', [e(k[0]), e(k[1], 'm:sub'), e(k[2], 'm:sup')])];
    case 'mover': { const c = text(k[1]).trim(); const acc = ({ '→': '\u20d7', '^': '\u0302', 'ˆ': '\u0302', '~': '\u0303', '˙': '\u0307', '\u20d7': '\u20d7' } as Record<string, string>)[c];
      if (acc) return [new X('m:acc', [new X('m:accPr', [new X('m:chr', [], { 'm:val': acc })]), e(k[0])])];
      if (/^[‾¯ˉ_]$/.test(c)) return [new X('m:bar', [new X('m:barPr', [new X('m:pos', [], { 'm:val': 'top' })]), e(k[0])])];
      return [new X('m:limUpp', [e(k[0]), e(k[1], 'm:lim')])]; }
    case 'munder': return [new X('m:limLow', [e(k[0]), e(k[1], 'm:lim')])];
    case 'munderover': return [new X('m:limUpp', [new X('m:e', [new X('m:limLow', [e(k[0]), e(k[1], 'm:lim')])]), e(k[2], 'm:lim')])];
    case 'mtable': return [new X('m:m', k.map(r => new X('m:mr', el(r).map(c => new X('m:e', seq(el(c)))))))];
    default: return seq(k);
  }
}
/** Convertit du LaTeX en équation Word modifiable. */
export function latexToOmml(latex: string, display = false, color?: string): X {
  const html = katex.renderToString(latex, { output: 'mathml', throwOnError: true, strict: false, displayMode: display, trust: false });
  const m = parse(html.slice(html.indexOf('<math'), html.indexOf('</math>') + 7)).kids[0] as Node;
  ink = color; let o: X; try { o = new X('m:oMath', conv(m)); } finally { ink = undefined; } return display ? new X('m:oMathPara', [o]) : o;
}
