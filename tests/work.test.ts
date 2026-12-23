import { afterAll, expect, test } from 'vitest';
import { existsSync, promises as fs } from 'node:fs';
import path from 'node:path';
import { strToU8, unzipSync, zipSync } from 'fflate';
import { accelerator, problem } from '../src/shared/shortcut';
import { exact } from '../src/core/docs/retouch';
import { sectionText } from '../src/core/docs/manager';
import { closeBrowser } from '../src/harness/chromium';
import { exam, logo } from './sample';
import { lab, tmp } from './util';

afterAll(closeBrowser);
const KEY = 'sk-secret-tres-long-123456';
const make = async (l: Awaited<ReturnType<typeof lab>>, spec: any = exam) => { const m = await l.s.docs.create(l.project.id, undefined, spec); await l.s.docs.finalize(m.id, l.root, 'Documents', 'Première version'); return m.id; };
const answer = (f: (n: number) => any) => { let n = 0; return (q: any) => (!q.tools.length ? { text: 'ok' } : { tools: [{ name: 'replace_selection', args: f(n++) }] }); };

test('raccourci : clavier français, touches interdites', () => {
  const p = { ctrlKey: true, altKey: true, shiftKey: false, key: 'q', code: 'KeyA' };
  expect(accelerator(p)).toBe('Control+Alt+Q'); expect(accelerator({ ...p, key: '@', code: 'KeyQ' }, 'a')).toBe('Control+Alt+A'); expect(accelerator({ ...p, key: 'Alt', code: 'AltLeft' })).toBeUndefined();
  expect([problem('Control+Alt+Space'), problem('Control+K'), problem('Control+Shift+D'), problem('K')].map(x => !x)).toEqual([true, false, false, false]);
});

test('retouche : un passage de texte change seul, au caractère près', async () => {
  const l = await lab(answer(() => ({ passage: 'des triangles' }))), id = await make(l), b0 = JSON.stringify((await l.s.docs.spec(id)).sections);
  const p = await l.api['docs.touch']({ docId: id, targets: [{ section: 'b', block: 0 }], mode: 'easier', selection: 'des carrés' });
  expect(JSON.stringify((await l.s.docs.spec(id)).sections)).toBe(b0); expect(p.before).toContain('des carrés'); expect(p.after).toContain('des triangles');
  const k = await l.api['docs.touchKeep'](p.id); expect([k.version, k.previous]).toEqual([2, 1]);
  expect(JSON.stringify((await l.s.docs.spec(id)).sections)).toBe(b0.replace('On empile des carrés', 'On empile des triangles')); expect((await l.s.docs.meta(id)).versions[1].note).toBe('Plus facile (Texte)');
  expect((await l.api['docs.compare'](id, 1, 2)).filter(x => x.status !== 'same').map(x => x.sectionId)).toEqual(['b']);
  await l.api['docs.restore'](id, 1); expect(JSON.stringify((await l.s.docs.spec(id)).sections)).toBe(b0); expect((await l.s.docs.meta(id)).versions).toHaveLength(3);
  await expect(l.api['docs.touchKeep'](p.id)).rejects.toThrow(/plus disponible/); expect((await l.s.store.usage()).length).toBeGreaterThan(0); await l.close();
}, 60_000);

test('retouche : une partie de question garde ses points, ses calculs sont refaits, le reste est verrouillé', async () => {
  const wrong = { text: '$x + 1 = 3$', marks: 9, answer: '$x = 5$', checks: [{ expr: '3-1', expected: '5' }] }, good = { ...wrong, answer: '$x = 2$', checks: [{ expr: '3-1', expected: '2' }] };
  const l = await lab(answer(n => ({ elements: [n ? good : wrong] }))), id = await make(l), a = (await l.s.docs.spec(id)).sections;
  const p = await l.api['docs.touch']({ docId: id, targets: [{ section: 'a', block: 0, part: 1 }], mode: 'easier' }); expect(l.llm.seen.filter(x => x.tools)).toHaveLength(2); expect(p).toMatchObject({ label: 'Question 1 b)', notes: [], checked: 1, passed: 1 }); expect(p.before).not.toContain('discriminant');
  await l.api['docs.touchKeep'](p.id); const b = (await l.s.docs.spec(id)).sections, q = b[0].blocks[0] as any; expect(q.parts[1]).toMatchObject({ text: '$x + 1 = 3$', marks: 4, lines: 4 }); expect(q.parts[0]).toEqual((a[0].blocks[0] as any).parts[0]); expect(b[0].blocks[1]).toEqual(a[0].blocks[1]); expect(b.slice(1)).toEqual(a.slice(1)); await l.close();
}, 60_000);

test('retouche : barème imposé, réponse inutilisable, document modifié entre-temps, arrêt', async () => {
  let mode = 'points'; const l = await lab(() => (mode === 'points' ? { tools: [{ name: 'replace_selection', args: { elements: [{ type: 'question', text: 'x', marks: 3, answer: 'y' }] } }] } : mode === 'hang' ? { hang: true } : { tools: [{ name: 'replace_selection', args: { elements: [{ type: 'question', text: 'Nouvelle', marks: 8, answer: 'Oui.' }] } }] })), id = await make(l), t = [{ section: 'b', block: 2 }], before = JSON.stringify(await l.s.docs.spec(id));
  await expect(l.api['docs.touch']({ docId: id, targets: t, mode: 'redo' })).rejects.toThrow(/proposition utilisable/); expect(JSON.stringify(await l.s.docs.spec(id))).toBe(before);
  mode = 'ok'; const p = await l.api['docs.touch']({ docId: id, targets: t, mode: 'remark', remark: 'Plus court' }); await l.s.docs.putSection(id, { ...exam.sections[3], title: 'Autre' }); await expect(l.api['docs.touchKeep'](p.id)).rejects.toThrow(/a changé/);
  mode = 'hang'; const w = l.api['docs.touch']({ docId: id, targets: t, mode: 'redo' }); setTimeout(() => void l.api['docs.touchStop'](id), 60); await expect(w).rejects.toMatchObject({ code: 'aborted' });
  await expect(l.api['docs.touch']({ docId: id, targets: t, mode: 'remark' })).rejects.toThrow(/remarque/); await expect(l.api['docs.touch']({ docId: id, targets: [{ section: 'zz', block: 0 }], mode: 'redo' })).rejects.toThrow(/n’existe plus/); await l.close();
}, 60_000);

test('passage exact : jamais au milieu d’une formule', () => {
  expect(exact('Soit $a+b$ et c.', 'et c')).toEqual({ before: 'Soit $a+b$ ', passage: 'et c', after: '.' }); expect(exact('Soit $a+b$ et c.', 'a+b')).toBeUndefined(); expect(exact('non non non', 'non')).toBeUndefined();
});

test('banque : ajout depuis un examen, doublons, recherche de l’agent, nouvel examen', async () => {
  const pix = Buffer.from(logo.split(',')[1], 'base64'), l = await lab(({ messages }) => (messages.at(-1).role === 'tool' ? { text: 'fini' } : { tools: [{ name: 'bank_search', args: { query: 'echelle MUR', criterion: 'D' } }, { name: 'bank_add', args: { questions: [{ level: 'MYP 4', chapter: 'Suites', criterion: 'B', blocks: [{ type: 'question', text: 'Calculer $u_3$.', marks: 8, answer: '9', checks: [{ expr: '3*3', expected: '9' }] }] }] } }] }));
  await fs.writeFile(path.join(l.root, 'photo.png'), pix); const spec = structuredClone(exam); spec.sections[2].blocks.unshift({ type: 'image', path: 'photo.png' }); const id = await make(l, spec), of = await l.api['bank.offer'](id);
  expect([of.level, of.subject, of.questions.map(q => q.criterion).join('')]).toEqual(['MYP 4', 'Mathématiques', 'ABCD']); expect(of.questions[3].context).toEqual(['figure']); expect(of.questions[2].context).toEqual(['image', 'figure']);
  const o = { docId: id, items: of.questions.map(q => ({ target: q.target })), subject: of.subject, level: of.level, chapter: 'Fonctions', context: true };
  expect(await l.api['bank.fromDoc'](o)).toEqual({ added: 4, known: 0 }); expect(await l.api['bank.fromDoc'](o)).toEqual({ added: 0, known: 4 }); expect((await l.api['bank.offer'](id)).questions.map(q => q.known)).toEqual([true, true, false, true]);
  await expect(l.api['bank.fromDoc']({ ...o, chapter: ' ' })).rejects.toThrow(/chapitre/); await fs.rm(path.join(l.root, 'photo.png'));
  const items = await l.go('cherche dans ma banque'); expect((items.find(i => i.type === 'tool' && i.name === 'bank_search') as any).output).toContain('échelle'); expect(l.asked.map(a => a.title)).toEqual(['Ajouter à la banque de questions']);
  let q = await l.api['bank.list'](); expect(q).toHaveLength(5); expect(await l.api['bank.html'](q.find(x => x.criterion === 'C')!.id)).toContain('data:image/png');
  const r = await l.api['bank.insert']({ projectId: l.project.id, ids: q.map(x => x.id), title: 'Contrôle commun' }), s = await l.s.docs.spec(r.meta.id), rep = r.meta.versions[0].report;
  expect(s.sections.map(x => x.criterion).join('')).toBe('ABCD'); expect(s.kind).toBe('myp'); expect([rep.checked, rep.passed, rep.issues.filter(i => i.level !== 'info').length]).toEqual([8, 8, 0]); expect(r.meta.versions[0].files).toHaveLength(4);
  const one = q.find(x => x.criterion === 'B')!; const r2 = await l.api['bank.insert']({ projectId: l.project.id, ids: [one.id], docId: id }); expect([r2.version, (await l.s.docs.spec(id)).totalMarks, r2.meta.versions[1].report.issues.filter(i => i.level === 'error' && !/photo\.png/.test(i.text)).length]).toEqual([2, 40, 0]);
  const gone = await l.api['bank.remove']([one.id]); expect(await l.api['bank.list']()).toHaveLength(4); await l.api['bank.undo'](gone); expect(await l.api['bank.list']()).toHaveLength(5);
  const edit = await l.api['bank.save']({ ...one, chapter: 'Autre' }); expect(edit.id).toBe(one.id); await expect(l.api['bank.save']({ level: 'MYP 1', chapter: 'x', blocks: [{ type: 'question', text: ' ' }] })).rejects.toThrow(/énoncé/); await l.close();
}, 90_000);

test('sauvegarde : aucune clé, restauration sur un ordinateur neuf, rien d’écrasé', async () => {
  const l = await lab(() => ({ text: `Voici : ${KEY}` })); await l.go(`Ma clé est ${KEY} et "Authorization: Bearer abcdef\\"`); await fs.writeFile(path.join(l.root, 'photo.png'), Buffer.from(logo.split(',')[1], 'base64')); const spec = structuredClone(exam); spec.sections[2].blocks.unshift({ type: 'image', path: 'photo.png' }); const id = await make(l, spec), of = await l.api['bank.offer'](id);
  await l.api['bank.fromDoc']({ docId: id, items: [{ target: of.questions[2].target }], subject: 'Maths', level: 'MYP 4', chapter: 'Fonctions', context: true }); await l.api['settings.set']({ userName: 'Camille', theme: 'nuit' }); l.s.store.config.access = { mode: 'full', folders: ['C:\\'] };
  const zip = path.join(await tmp(), 's.zip'); (l.host as any).saveAs = async () => zip; expect(await l.api['data.export']()).toBe(zip); const z = unzipSync(await fs.readFile(zip)); const all = Object.values(z).map(x => Buffer.from(x).toString('latin1')).join('\n'); expect(all).not.toContain(KEY); expect(Object.keys(z).some(k => /secret/.test(k))).toBe(false);
  // Ordinateur neuf.
  const n = await lab(() => ({ text: 'ok' })); (n.host as any).pickFiles = async () => [zip]; const mine = await n.api['session.create'](n.project.id); await n.s.store.flushAll(); const i = (await n.api['data.inspect']())!; expect(i).toMatchObject({ sessions: 1, documents: 1, questions: 1, settings: true });
  const r = await n.api['data.restore'](i.token, { settings: true }); expect(r).toMatchObject({ sessions: 1, documents: 1, questions: 1, settings: true }); expect(existsSync(r.copy)).toBe(true); expect(n.s.store.config.access.mode).toBe('ask'); expect([n.s.store.config.settings.userName, n.s.store.config.settings.theme]).toEqual(['Camille', 'nuit']); expect(n.s.vault.get('key:arena')).toBe(KEY);
  const ss = await n.s.store.listSessions(), back = ss.find(x => x.id === l.sid)!; expect(ss.some(x => x.id === mine.id)).toBe(true); const pid = back.projectId; expect(pid).not.toBe(n.project.id); const docs = await n.api['docs.list'](pid); expect(docs[0].versions[0].files.every(f => existsSync(f) && f.startsWith(n.s.project(pid).path))).toBe(true); expect((await n.api['docs.pdf'](id, 1, false)).slice(0, 5)).toBe('JVBER'); expect(existsSync(path.join(n.s.project(pid).path, 'photo.png'))).toBe(true); expect(await n.api['bank.html']((await n.api['bank.list']())[0].id)).toContain('data:image/png');
  // Deuxième fois : rien ne change. Une discussion plus récente ici est gardée.
  const j = (await n.api['data.inspect']())!; expect(j.newer).toEqual({ sessions: 0, documents: 0, questions: 0 }); expect(await n.api['data.restore'](j.token, { settings: false })).toMatchObject({ sessions: 0, documents: 0, questions: 0 });
  await expect(n.api['data.restore'](j.token, { settings: false })).rejects.toThrow(/de nouveau/); await l.close(); await n.close();
}, 90_000);

test('sauvegarde piégée ou abîmée : refusée, rien hors des données', async () => {
  const l = await lab(() => ({ text: 'ok' })), f = path.join(await tmp(), 'x.zip'); (l.host as any).pickFiles = async () => [f]; const go = async (z: any) => { await fs.writeFile(f, zipSync(Object.fromEntries(Object.entries(z).map(([k, v]) => [k, strToU8(typeof v === 'string' ? v : JSON.stringify(v))])))); return l.api['data.inspect'](); };
  await fs.writeFile(f, 'pas un zip'); await expect(l.api['data.inspect']()).rejects.toThrow(/lisible/); await expect(go({ 'a.txt': 'x' })).rejects.toThrow(/lisible/); await expect(go({ 'config.json': { schema: 99, projects: [] } })).rejects.toThrow(/plus récente/);
  const i = (await go({ 'config.json': { schema: 1, projects: [{ id: 'p1', name: '../../dehors', path: '/etc' }], settings: { logo: 'http://x', budget: { taskUsd: -5 } } }, 'secrets.json': '{"key:arena":"x"}', '../evil.json': 'x', 'sessions/../../evil.json': 'x', 'sessions/s1.json': { id: 's2', items: [], llm: [], projectId: 'p1' }, 'documents/da1/meta.json': { id: 'da1', projectId: 'p1', title: 'T', kind: 'libre', lang: 'fr', updatedAt: 5, versions: [{ n: 1, files: ['/etc/passwd', '/bin/x.exe'], report: {} }] }, 'documents/da1/v1.json': { kind: 'libre', lang: 'fr', title: 'T', sections: [] }, 'banque.json': { items: [{ id: '../x', blocks: [] }, null] } }))!;
  expect([i.sessions, i.documents]).toEqual([0, 1]); const r = await l.api['data.restore'](i.token, { settings: true }); expect(r).toMatchObject({ sessions: 0, documents: 1, questions: 0 }); expect((await l.s.docs.meta('da1')).versions[0].files).toEqual([]); const p = l.s.store.config.projects.at(-1)!; expect(path.dirname(p.path)).toBe(path.join(l.host.documentsDir, 'Agent Studio')); expect(l.s.store.config.settings.budget.taskUsd).toBe(2); expect(l.s.store.config.settings.logo).toBeUndefined(); await l.close();
}, 60_000);

test('ancienne sauvegarde (1.0 à 1.3) : discussions et documents retrouvés', async () => {
  const l = await lab(() => ({ text: 'ok' })), id = await make(l), m = await l.s.docs.meta(id), f = path.join(await tmp(), 'v1.zip'); (l.host as any).pickFiles = async () => [f];
  await fs.writeFile(f, zipSync({ 'config.json': strToU8(JSON.stringify(l.s.store.config)), [`documents/${id}/meta.json`]: strToU8(JSON.stringify(m)), [`documents/${id}/v1.json`]: strToU8(JSON.stringify(await l.s.docs.spec(id, 1))), [`documents/${id}/draft.json`]: strToU8(JSON.stringify(await l.s.docs.spec(id))) })); await l.s.docs.remove(id);
  const i = (await l.api['data.inspect']())!; expect((await l.api['data.restore'](i.token, { settings: false })).documents).toBe(1); expect((await l.s.docs.meta(id)).versions[0].files).toEqual(m.versions[0].files); expect(sectionText((await l.s.docs.spec(id)).sections[0])).toContain('Résolvez'); await l.close();
}, 60_000);

test('notifications : seulement quand l’utilisateur est ailleurs, sans détail sensible', async () => {
  let watching = false; const l = await lab(() => ({ text: 'ok' })), said: { title: string; body: string }[] = [], closed: string[] = []; let click = () => {}; Object.assign(l.host, { watching: () => watching, focusMain: () => said.push({ title: 'fenêtre', body: '' }), notify: (n: any, on: () => void) => { said.push(n); click = on; return () => closed.push(n.title); } });
  const wait = () => new Promise(r => setTimeout(r, 60)); const end = async (end: string) => { l.s.emit('run', { sessionId: l.sid, running: false, end } as any); await wait(); };
  await end('ok'); expect(said.map(x => x.title)).toEqual(['Travail terminé']); await end('stopped'); expect(said).toHaveLength(1); watching = true; await end('ok'); expect(said).toHaveLength(1); watching = false;
  l.s.emit('question', { id: 'q1', sessionId: l.sid, question: 'Quel niveau ?', options: [] } as any); await wait(); expect(said[1]).toEqual({ title: 'L’agent vous pose une question', body: 'Quel niveau ?' }); l.s.emit('questionDone', { id: 'q1' } as any); expect(closed).toContain('L’agent vous pose une question');
  let opened: any; const off = l.s.onAny((k, d) => { if (k === 'command') opened = d; }); click(); expect(opened).toEqual({ name: 'open', session: l.sid }); off(); await l.api['settings.set']({ notify: { done: false, ask: true } }); const n = said.length; await end('error'); expect(said).toHaveLength(n); await l.close();
});
