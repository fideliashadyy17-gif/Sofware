import { afterAll, expect, test } from 'vitest';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { strFromU8, unzipSync } from 'fflate';
import { Documents } from '../src/core/docs/manager';
import { runCheck, verifySpec } from '../src/core/docs/verify';
import { sanitizeSvg, drawDiagram } from '../src/core/docs/diagrams';
import { mdToHtml } from '../src/core/docs/md';
import { pdfText } from '../src/core/docs/pdf';
import { DEFAULTS } from '../src/core/store';
import { chromiumHost, closeBrowser } from '../src/harness/chromium';
import { exam, logo } from './sample';

const tmp = () => fs.mkdtemp(path.join(os.tmpdir(), 'as-doc-'));
const SHOTS = process.env.SHOTS;
afterAll(closeBrowser);

test('les calculs sont réellement recalculés', () => {
  expect(runCheck({ expr: '3*(2+5)', expected: '21' }).ok).toBe(true);
  expect(runCheck({ expr: '3*(2+5)', expected: '22' })).toMatchObject({ ok: false, got: '21' });
  expect(runCheck({ expr: '7/2', expected: '3,5' }).ok).toBe(true);
  expect(runCheck({ expr: '2²+√(9)', expected: '7' }).ok).toBe(true);
  expect(runCheck({ expr: 'max(3,5)', expected: '5' }).ok).toBe(true);
  expect(runCheck({ expr: '1/3', expected: '0.33', tolerance: 0.01 }).ok).toBe(true);
  expect(runCheck({ expr: '[1,2]+[3,4]', expected: '[4,6]' }).ok).toBe(true);
  expect(runCheck({ expr: 'import({a:1})', expected: '1' }).ok).toBe(false);
  expect(runCheck({ expr: 'x+', expected: '1' }).error).toBeTruthy();
});
test('barème et critères incohérents sont signalés', () => {
  const s = structuredClone(exam); s.totalMarks = 40; s.sections[0].blocks[0].marks = 9; s.sections.pop();
  const t = verifySpec(s).issues.map(i => i.text).join('\n');
  expect(t).toMatch(/annonce 9 points, mais les parties en totalisent 8/); expect(t).toMatch(/Total réel des questions : 24/); expect(t).toMatch(/non évalués dans ce sujet : D/);
});
test('le contenu dangereux est neutralisé', () => {
  const s = sanitizeSvg('<svg onload="x()"><script>1</script><a href="javascript:x"><rect width="5"/></a><image href="http://e/x.png"/></svg>').svg;
  expect(s).not.toMatch(/onload|script|http:\/\/e/);
  expect(mdToHtml('<img src=x onerror=alert(1)> [a](javascript:alert(1))')).not.toMatch(/<img|href="javascript/);
  expect(mdToHtml('Il coûte $5 et $10.')).not.toMatch(/katex/);
  expect(() => drawDiagram({ type: 'plot', xRange: [3, 1], yRange: [0, 1] }, '#000000')).toThrow(/intervalles/);
});
test('examen complet : sujet et corrigé séparés, en PDF et Word', async () => {
  const dir = await tmp(), root = await tmp(), seen: any[] = [];
  const d = new Documents(dir, chromiumHost(root), () => ({ ...DEFAULTS.settings, logo }), m => seen.push(m));
  const m = await d.create('p', 's', exam); const { version: v } = await d.finalize(m.id, root, 'Documents', 'Première version');
  expect(v.report.issues.filter(i => i.level !== 'info')).toEqual([]);
  expect(v.report).toMatchObject({ ok: true, checked: 7, passed: 7 }); expect(v.files).toHaveLength(4);
  const [sp, sd, cp, cd] = await Promise.all(v.files.map(f => fs.readFile(f)));
  const sujet = await pdfText(sp), corr = await pdfText(cp);
  expect(sujet).not.toMatch(/discriminant|zéros de/); expect(corr).toMatch(/discriminant/); expect(corr).toMatch(/Réservé à l’enseignant/);
  // Le numéro du sommaire correspond à la page réelle.
  const pageOf = (t: string, s: string) => t.split(/— Page (\d+) —/).reduce((a, x, i, l) => (i % 2 === 0 && i > 4 && x.includes(s) && !a ? +l[i - 1] : a), 0);
  const real = pageOf(sujet, 'Une échelle est posée'); expect(sujet).toMatch(new RegExp(`Application dans un contexte réel\\s*${real}`));
  const z = unzipSync(sd), doc = strFromU8(z['word/document.xml']);
  expect([doc.includes('<m:rad>'), doc.includes('discriminant')]).toEqual([true, false]); expect(Object.keys(z).some(k => /media\/.*png/.test(k))).toBe(true);
  const c2 = strFromU8(unzipSync(cd)['word/document.xml']); expect(['<m:nary>', '<m:f>', 'discriminant'].map(k => c2.includes(k))).toEqual([true, true, true]);
  // Une correction ciblée crée une version, comparable et réversible.
  const sec = structuredClone(exam.sections[1]); sec.blocks[0].text = 'On empile des cubes.'; await d.putSection(m.id, sec);
  const r2 = await d.finalize(m.id, root, 'Documents', 'Cubes', ['pdf']); const diff = await d.compare(m.id, 1, 2);
  expect(diff.filter(x => x.status === 'changed').map(x => x.sectionId)).toEqual(['b']); expect(r2.version.n).toBe(2);
  const r3 = await d.restore(m.id, 1, root, 'Documents'); expect((await d.compare(m.id, 1, r3.version.n)).every(x => x.status === 'same')).toBe(true);
  await expect(d.putSection(m.id, { title: 'X', blocks: [{ type: 'truc' }] })).rejects.toThrow(/type inconnu/);
  if (SHOTS) { await fs.mkdir(SHOTS, { recursive: true }); await fs.writeFile(path.join(SHOTS, 'sujet.pdf'), sp); await fs.writeFile(path.join(SHOTS, 'corrige.pdf'), cp); await fs.writeFile(path.join(SHOTS, 'sujet.docx'), sd); await fs.writeFile(path.join(SHOTS, 'corrige.docx'), cd); }
}, 120_000);
