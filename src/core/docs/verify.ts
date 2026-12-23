import { all, create, type MathJsInstance } from 'mathjs';
import type { Check, Criterion, DocIssue, DocSpec } from '../../shared/types';
import { marksByCriterion, questionMarks, totalMarks } from './labels';

let mj: MathJsInstance | undefined; let ev: ((s: string) => any) | undefined;
function evaluator() {
  if (!ev) {
    mj = create(all, {}); ev = mj.evaluate.bind(mj);
    // Une expression de vérification ne doit rien pouvoir redéfinir.
    const no = () => { throw new Error('fonction interdite'); };
    mj.import({ import: no, createUnit: no, evaluate: no, parse: no, simplify: mj.simplify, compile: no, parser: no }, { override: true });
  }
  return { m: mj!, ev: ev! };
}
const norm = (s: string, comma: boolean) => (comma ? s.replace(/(\d),(\d)/g, '$1.$2') : s).replace(/\*\*/g, '^').replace(/[×·]/g, '*').replace(/÷/g, '/').replace(/[−–]/g, '-').replace(/π/g, 'pi').replace(/√\(/g, 'sqrt(').replace(/²/g, '^2').replace(/³/g, '^3');

/** Recalcule une égalité. Les virgules décimales françaises ne sont converties qu'en dehors des fonctions à plusieurs arguments. */
export function runCheck(c: Check): { ok: boolean; got?: string; error?: string } {
  const { m, ev } = evaluator();
  const calc = (s: string) => { const src = String(s); if (src.length > 500) throw new Error('expression trop longue'); return ev(norm(src, !/[a-z]\w*\(|\[/i.test(src))); };
  try {
    const a = calc(c.expr), b = calc(c.expected);
    const eq = (x: any, y: any): boolean => {
      if (typeof x === 'boolean' || typeof y === 'boolean') return x === y;
      const mx = x?.toArray?.() ?? x, my = y?.toArray?.() ?? y;
      if (Array.isArray(mx) || Array.isArray(my)) return Array.isArray(mx) && Array.isArray(my) && mx.length === my.length && mx.every((v, i) => eq(v, my[i]));
      const d = Number(m.abs(m.subtract(x, y) as any)), scale = Math.max(1, Number(m.abs(y)));
      return d <= (c.tolerance ?? 1e-6 * scale) + 1e-12;
    };
    return { ok: eq(a, b), got: m.format(a, { precision: 10 }) };
  } catch (e: any) { return { ok: false, error: e.message }; }
}

export function verifySpec(s: DocSpec): { checked: number; passed: number; issues: DocIssue[] } {
  const issues: DocIssue[] = []; let checked = 0, passed = 0, q = 0, unanswered = 0, unchecked = 0; const ids = new Set<string>();
  const checks = (cs: Check[] | undefined, where: string) => { for (const c of cs ?? []) { checked++; const r = runCheck(c); if (r.ok) passed++; else issues.push({ level: 'error', where, text: r.error ? `Calcul illisible « ${c.expr} » : ${r.error}` : `Calcul faux : ${c.expr} = ${r.got}, et non ${c.expected}.` }); } };
  for (const x of s.sections) {
    if (ids.has(x.id)) issues.push({ level: 'error', where: x.title, text: `Identifiant de section en double : ${x.id}` }); ids.add(x.id);
    if (!x.blocks.length) issues.push({ level: 'warn', where: x.title, text: 'Section vide.' });
    for (const b of x.blocks) {
      if (b.type === 'table' && b.rows.some(r => r.length !== b.headers.length)) issues.push({ level: 'error', where: x.title, text: `Tableau${b.caption ? ` « ${b.caption} »` : ''} : des lignes n’ont pas le même nombre de colonnes que l’en-tête.` });
      if (b.type !== 'question') continue; q++; const w = `Question ${q}`; checks(b.checks, w);
      if (b.parts?.length) {
        const sum = b.parts.reduce((n, p) => n + (p.marks ?? 0), 0); if (b.marks && sum && sum !== b.marks) issues.push({ level: 'error', where: w, text: `Le barème annonce ${b.marks} points, mais les parties en totalisent ${sum}.` });
        b.parts.forEach((p, i) => { const pw = `${w}${p.label ?? 'abcdefghij'[i] ?? ''}`; checks(p.checks, pw); if (!p.answer) unanswered++; else if (/\d/.test(p.answer) && !p.checks?.length && !b.checks?.length) unchecked++; });
      } else if (!b.answer) unanswered++; else if (/\d/.test(b.answer) && !b.checks?.length) unchecked++;
      if (s.kind === 'myp' && !(b.criterion ?? x.criterion)) issues.push({ level: 'warn', where: w, text: 'Aucun critère MYP (A à D) n’est indiqué.' });
      if (s.kind === 'myp' && !questionMarks(b)) issues.push({ level: 'warn', where: w, text: 'Aucun point n’est attribué.' });
    }
  }
  const tot = totalMarks(s); if (s.totalMarks && tot && tot !== s.totalMarks) issues.push({ level: 'error', text: `Total annoncé : ${s.totalMarks} points. Total réel des questions : ${tot}.` });
  if (s.kind === 'myp') { const m = marksByCriterion(s), miss = (['A', 'B', 'C', 'D'] as Criterion[]).filter(c => !m.has(c)); if (miss.length) issues.push({ level: 'info', text: `Critères non évalués dans ce sujet : ${miss.join(', ')}.` }); }
  if (unanswered && s.kind !== 'libre') issues.push({ level: 'warn', text: `${unanswered} question(s) sans réponse dans le corrigé.` });
  if (unchecked) issues.push({ level: 'warn', text: `${unchecked} réponse(s) chiffrée(s) sans calcul de contrôle : à relire par l’enseignant.` });
  return { checked, passed, issues };
}
