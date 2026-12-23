import type { Criterion, DocSpec } from '../../shared/types';
export const L = {
  fr: { toc: 'Sommaire', answer: 'Corrigé', answerOf: 'Corrigé', marking: 'Barème', marks: (n: number) => `${n} point${n > 1 ? 's' : ''}`, subject: 'Matière', level: 'Niveau', duration: 'Durée', total: 'Total', date: 'Date', name: 'Nom et prénom', cls: 'Classe', criterion: 'Critère', exercise: 'Question', instr: 'Consignes', fig: 'Figure', tab: 'Tableau', points: 'Points', level8: 'Niveau atteint', assessed: 'Critères évalués', by: 'Auteur', kinds: { myp: 'Évaluation MYP', manuel: 'Manuel', fiche: 'Fiche', libre: 'Document' }, callout: { definition: 'Définition', exemple: 'Exemple', astuce: 'Astuce', attention: 'Attention', info: 'À savoir' }, confidential: 'Réservé à l’enseignant' },
  en: { toc: 'Contents', answer: 'Answer', answerOf: 'Answer key', marking: 'Marking', marks: (n: number) => `${n} mark${n > 1 ? 's' : ''}`, subject: 'Subject', level: 'Level', duration: 'Duration', total: 'Total', date: 'Date', name: 'Full name', cls: 'Class', criterion: 'Criterion', exercise: 'Question', instr: 'Instructions', fig: 'Figure', tab: 'Table', points: 'Marks', level8: 'Level achieved', assessed: 'Assessed criteria', by: 'Author', kinds: { myp: 'MYP assessment', manuel: 'Textbook', fiche: 'Worksheet', libre: 'Document' }, callout: { definition: 'Definition', exemple: 'Example', astuce: 'Tip', attention: 'Caution', info: 'Good to know' }, confidential: 'For the teacher only' },
};
type N = Record<Criterion, string>;
const T: [RegExp, N, N][] = [
  [/math/i, { A: 'Connaissances et compréhension', B: 'Recherche de modèles', C: 'Communication', D: 'Application des mathématiques dans des contextes de la vie réelle' }, { A: 'Knowing and understanding', B: 'Investigating patterns', C: 'Communicating', D: 'Applying mathematics in real-life contexts' }],
  [/scien|physi|chimi|chemi|biolog|svt/i, { A: 'Connaissances et compréhension', B: 'Recherche et élaboration', C: 'Traitement et évaluation', D: 'Réflexion sur les répercussions de la science' }, { A: 'Knowing and understanding', B: 'Inquiring and designing', C: 'Processing and evaluating', D: 'Reflecting on the impacts of science' }],
  [/histoire|géo|geo|history|individu|société|societ|econom|économ/i, { A: 'Connaissances et compréhension', B: 'Recherche', C: 'Communication', D: 'Pensée critique' }, { A: 'Knowing and understanding', B: 'Investigating', C: 'Communicating', D: 'Thinking critically' }],
  [/design|techno/i, { A: 'Recherche et analyse', B: 'Développement des idées', C: 'Création de la solution', D: 'Évaluation' }, { A: 'Inquiring and analysing', B: 'Developing ideas', C: 'Creating the solution', D: 'Evaluating' }],
  [/acquisition|langue (étrangère|vivante)|foreign/i, { A: 'Compréhension orale', B: 'Compréhension écrite', C: 'Expression orale', D: 'Expression écrite' }, { A: 'Listening', B: 'Reading', C: 'Speaking', D: 'Writing' }],
  [/littérat|literat|français|english|langue|language/i, { A: 'Analyse', B: 'Organisation', C: 'Production de texte', D: 'Utilisation de la langue' }, { A: 'Analysing', B: 'Organizing', C: 'Producing text', D: 'Using language' }],
];
export function criterionName(s: DocSpec, c: Criterion): string {
  return s.criterionNames?.[c] ?? T.find(([r]) => r.test(s.subject ?? ''))?.[s.lang === 'fr' ? 1 : 2][c] ?? '';
}
export function marksByCriterion(s: DocSpec): Map<Criterion, number> {
  const m = new Map<Criterion, number>();
  for (const x of s.sections) for (const b of x.blocks) if (b.type === 'question') { const c = b.criterion ?? x.criterion; if (c) m.set(c, (m.get(c) ?? 0) + questionMarks(b)); }
  return new Map([...m].sort(([a], [b]) => a.localeCompare(b)));
}
export const questionMarks = (b: { marks?: number; parts?: { marks?: number }[] }) => b.parts?.some(p => p.marks) ? b.parts.reduce((n, p) => n + (p.marks ?? 0), 0) : b.marks ?? 0;
export const totalMarks = (s: DocSpec) => s.sections.flatMap(x => x.blocks).reduce((n, b) => n + (b.type === 'question' ? questionMarks(b) : 0), 0);
export const accentOf = (s: DocSpec) => (/^#[0-9a-f]{6}$/i.test(s.accent ?? '') ? s.accent! : ({ myp: '#1f4e8c', manuel: '#1d6b57', fiche: '#8a4b14', libre: '#33475b' })[s.kind]);
export const wantsCover = (s: DocSpec) => s.cover ?? s.kind !== 'fiche';
export const wantsToc = (s: DocSpec) => s.toc ?? (s.kind !== 'fiche' && s.sections.length > 1);
