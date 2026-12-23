import katex from 'katex';
import { Marked, type Tokens } from 'marked';

export const esc = (s: string) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export function math(latex: string, display: boolean, onError?: (m: string) => void): string {
  try { return katex.renderToString(latex, { displayMode: display, throwOnError: true, strict: false, trust: false, output: 'htmlAndMathml' }); }
  catch (e: any) { onError?.(`Formule illisible « ${latex} » : ${String(e.message).replace(/^KaTeX parse error:\s*/, '')}`); return `<code class="math-err">${esc(latex)}</code>`; }
}

const ext = {
  extensions: [
    { name: 'mathBlock', level: 'block' as const, start: (s: string) => s.match(/\$\$|\\\[/)?.index, tokenizer(s: string) { const m = /^\$\$([\s\S]+?)\$\$|^\\\[([\s\S]+?)\\\]/.exec(s); return m ? { type: 'mathBlock', raw: m[0], text: (m[1] ?? m[2]).trim() } : undefined; } },
    { name: 'mathInline', level: 'inline' as const, start: (s: string) => s.match(/\$|\\\(/)?.index, tokenizer(s: string) { const m = /^\$\$([^$]+?)\$\$|^\$(?!\s)((?:\\.|[^$\\\n])+?)(?<!\s)\$(?!\d)|^\\\((.+?)\\\)/.exec(s); return m ? { type: 'mathInline', raw: m[0], text: (m[1] ?? m[2] ?? m[3]).trim() } : undefined; } },
  ],
};
export const lexer = new Marked({ gfm: true, breaks: false }, ext as any);

export function mdToHtml(md: string, onError?: (m: string) => void, code?: (text: string, lang?: string) => string): string {
  const m = new Marked({ gfm: true, breaks: false });
  m.use({
    extensions: ext.extensions.map(e => ({ ...e, renderer: (t: any) => math(t.text, e.name === 'mathBlock', onError) })) as any,
    renderer: {
      // Le HTML brut est affiché comme du texte, jamais interprété.
      html: (t: Tokens.HTML | Tokens.Tag) => esc(t.text),
      image: (t: Tokens.Image) => esc(t.text || t.href),
      ...(code ? { code: (t: Tokens.Code) => code(t.text, t.lang) } : {}),
      link(t: Tokens.Link) { const ok = /^(https?:|mailto:|#)/i.test(t.href); const inner = this.parser.parseInline(t.tokens); return ok ? `<a href="${esc(t.href)}">${inner}</a>` : inner; },
    },
  });
  return m.parse(md ?? '', { async: false }) as string;
}
/** Version texte, pour comparer deux versions. */
export const plain = (s?: string) => (s ?? '').replace(/\r/g, '').trim();
