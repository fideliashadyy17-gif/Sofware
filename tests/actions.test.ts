import { expect, test } from 'vitest';
import { examPrompt, fixPrompt, isCut, points, sitePrompt, type ExamForm } from '../src/shared/actions';
import { lastText } from '../src/harness/mock-llm';
import { lab } from './util';
const E: ExamForm = { topic: ' Fonctions  affines ', subject: 'Mathématiques', level: 'MYP 4', criteria: ['D', 'A'], minutes: 90, lang: 'en', notes: '' };
test('examen : critères, points, durée et langue sont dans la demande', () => {
  const t = examPrompt(E, 2); expect(t.split('\n')[0]).toBe('Crée un examen : Fonctions affines (Mathématiques, MYP 4)'); expect(t).toMatch(/critères MYP A et D : 8 points par critère, 16 points/); expect(t).toContain('90 minutes'); expect(t).toContain('en anglais'); expect(t).toContain('fichiers joints'); expect(t).toContain('document séparé');
  expect(examPrompt({ ...E, criteria: ['B'] })).toContain('le critère MYP B : 8 points'); const n = examPrompt({ ...E, criteria: [], subject: '', level: '' }); expect(n.split('\n')[0]).toBe('Crée un examen : Fonctions affines'); expect(n).toContain('sans critère MYP, sur 20 points'); expect(n).not.toContain('Précisions'); expect(points(['A', 'B', 'C', 'D'])).toBe(32);
});
test('site : rien n’est inventé, les fichiers existants sont préservés', () => { const t = sitePrompt({ name: '', about: 'notre école', pages: 'many', style: 'vif', notes: 'en bleu' }); expect(t.split('\n')[0]).toBe('Crée un site : notre école'); expect(t).toContain('Plusieurs pages'); expect(t).toContain('À compléter'); expect(t).toContain('nouveau dossier'); expect(t).toContain('Précisions : en bleu'); });
test('PDF : document ou copie d’élève, texte abîmé et PDF scanné', () => {
  const o = { name: 'sujet.pdf', mode: 'text' as const, total: 20, scanned: false, notes: '' }, t = fixPrompt(o); expect(t).toContain('avant, après'); expect(t).toContain('extrait du fichier'); expect(t).toContain('reste intact');
  const c = fixPrompt({ ...o, mode: 'copy', total: 32, key: 'bareme.docx', scanned: true }); expect(c).toContain('Total sur 32'); expect(c).toContain('« bareme.docx »'); expect(c).toContain('en images'); expect(c).toContain('je la validerai'); expect(fixPrompt({ ...o, mode: 'copy' })).toContain('résous d’abord');
  expect(isCut('a\n\n… [120 caractères masqués] …\n\nb')).toBe(true); expect(isCut('x [… 4 pages non lues]')).toBe(true); expect(isCut('Page 1 …')).toBe(false);
});
test('action : la demande et le PDF arrivent au modèle, les choix sont mémorisés', async () => {
  let got = ''; const l = await lab(({ messages }) => { got ||= lastText(messages); return { text: 'Fait.' }; }); got = ''; await l.go(fixPrompt({ name: 'sujet.pdf', mode: 'text', total: 20, scanned: false, notes: '' }), [{ name: 'sujet.pdf', kind: 'text', mime: 'text/plain', data: 'f(4) = 13' }]); expect(got).toMatch(/^Corrige le document : sujet\.pdf/); expect(got).toContain('f(4) = 13');
  await l.api['settings.set']({ quick: { exam: { subject: 'Maths', level: 'MYP 3', criteria: ['A'], minutes: 30, lang: 'fr' } } }); expect((await l.api['app.state']()).settings.quick!.exam!.level).toBe('MYP 3'); await l.close();
});
