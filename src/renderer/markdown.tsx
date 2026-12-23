import DOMPurify from 'dompurify';
import hljs from 'highlight.js/lib/common';
import katex from 'katex';
import { Marked } from 'marked';
import { memo, useMemo } from 'react';
import { call } from './bridge';
import { attempt, toast } from './store';
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const math = (t: string, d: boolean) => { try { return katex.renderToString(t, { displayMode: d, throwOnError: false, output: 'html' }); } catch { return esc(t); } };
const m = new Marked({ gfm: true, breaks: true, renderer: {
  html: ({ text }) => esc(text),
  code: ({ text, lang }) => { const l = (lang ?? '').split(/\s/)[0], h = l && hljs.getLanguage(l) ? hljs.highlight(text, { language: l }).value : esc(text); return `<div class="code"><header><span>${esc(l || 'texte')}</span><button type="button" data-copy>Copier</button></header><pre><code>${h}</code></pre></div>`; },
}, extensions: [
  { name: 'mathb', level: 'block', start: s => s.indexOf('$$'), tokenizer(s) { const x = /^\$\$([\s\S]+?)\$\$/.exec(s); return x ? { type: 'mathb', raw: x[0], t: x[1] } : undefined; }, renderer: t => math(t.t, true) },
  { name: 'mathi', level: 'inline', start: s => s.indexOf('$'), tokenizer(s) { const x = /^\$(?!\s)((?:\\.|[^$\\\n])+?)(?<!\s)\$(?!\d)/.exec(s); return x ? { type: 'mathi', raw: x[0], t: x[1] } : undefined; }, renderer: t => math(t.t, false) },
] });
export const Markdown = memo(({ text }: { text: string }) => {
  const html = useMemo(() => DOMPurify.sanitize(m.parse(text) as string, { FORBID_TAGS: ['style', 'form', 'iframe', 'img'], ADD_ATTR: ['data-copy'] }), [text]);
  return <div className="md" dangerouslySetInnerHTML={{ __html: html }} onClick={e => {
    const t = e.target as HTMLElement, a = t.closest('a'); if (a) { e.preventDefault(); const u = a.getAttribute('href') ?? ''; if (/^https?:/.test(u)) void attempt(() => call('preview.external', u)); }
    if (t.closest('[data-copy]')) { void navigator.clipboard.writeText(t.closest('.code')?.querySelector('pre')?.textContent ?? '').then(() => toast('Code copié.', 'ok')); }
  }} />;
});
