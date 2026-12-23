import { strToU8, zipSync } from 'fflate';
import { createHash } from 'node:crypto';
import { existsSync, promises as fs } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { officeText } from '../src/core/office';
import { cleanSpeech } from '../src/core/speech';
import { listener, LOCAL, modelHears, patience, Phrases, pieces, RATE, span, threads, wav } from '../src/shared/speech';
import { lab } from './util';

const prov = (o: any) => ({ id: 'x', name: 'X', kind: 'openai', baseUrl: 'https://x.test/v1', models: [], hasKey: true, ...o }) as any;
const pcm = (f: (t: number) => number, s: number) => Int16Array.from({ length: s * RATE }, (_, i) => f(i / RATE) * Math.sin(i / 7) * 12000);
const orig = structuredClone(LOCAL); afterEach(() => { Object.assign(LOCAL.base, orig.base); });

test('dictée : les phrases sont séparées aux pauses, rien n’est perdu à l’arrêt', () => {
  const p = new Phrases(), run = (level: number, s: number) => { const out: any[] = []; for (let i = 0; i < s * 20; i++) { const r = p.feed(level, RATE / 20); if (r) out.push(r); } return out; };
  expect(run(0.002, 1)).toEqual([]); expect(run(0.1, 2)).toEqual([]); const a = run(0.002, 1.5); expect(a).toHaveLength(1); expect(a[0][0]).toBeLessThanOrEqual(RATE); expect(a[0][1]).toBeGreaterThan(3 * RATE);
  run(0.1, 1); const last = p.end(); expect(last![0]).toBe(a[0][1]); expect(last![1]).toBe(5.5 * RATE); expect(p.end()).toBeUndefined();
});
test('dictée : le silence n’est jamais envoyé, une longue parole est coupée', () => {
  const q = new Phrases(); for (let i = 0; i < 400; i++) expect(q.feed(0.001, 800)).toBeUndefined(); expect(q.end()).toBeUndefined(); expect(q.spoke).toBe(false);
  let n = 0; for (let i = 0; i < 1200; i++) if (q.feed(0.1, 800)) n++; expect(n).toBe(2);
});
test('long audio : coupé dans les silences, sans trou ni recouvrement', () => {
  const x = pcm(t => (t % 10 > 9 ? 0 : 1), 150), l = pieces(x); expect(l[0][0]).toBe(0); expect(l.at(-1)![1]).toBe(x.length); l.slice(1).forEach((p, i) => expect(p[0]).toBe(l[i][1])); for (const [, b] of l.slice(0, -1)) expect((b / RATE) % 10).toBeGreaterThan(8.9); expect(wav(x).length).toBe(44 + x.length * 2);
});
test('services : seuls ceux qui savent écouter sont proposés', () => {
  expect(listener(prov({ baseUrl: 'https://api.arena.ai/v1' }))).toBeUndefined(); expect(listener(prov({ baseUrl: 'https://api.groq.com/openai/v1' }))).toMatchObject({ how: 'file', model: 'whisper-large-v3-turbo' }); expect(listener(prov({ baseUrl: 'https://api.groq.com/openai/v1', hasKey: false }))).toBeUndefined();
  expect(modelHears(prov({}), { id: 'm' })).toBe(false); expect(modelHears(prov({}), { id: 'm', audio: true })).toBe(true); expect(modelHears(undefined, undefined)).toBe(false);
});
test('textes inventés sur du silence : retirés', () => { expect(cleanSpeech(' [Musique]\n Bonjour à tous.\n Sous-titres réalisés par la communauté d’Amara.org\n')).toBe('Bonjour à tous.'); });
test('transcription par un service : langue transmise, erreur expliquée, son effacé', async () => {
  const l = await lab(() => ({ text: 'ok' }), undefined, { voice: { engine: 'api', lang: 'fr-FR', providerId: 'arena', model: 'whisper-1', chosen: true } }), b = Buffer.from(wav(pcm(() => 1, 1))).toString('base64');
  expect((await l.api['speech.state']()).ready).toBe(true); expect(await l.api['speech.transcribe'](b, 'fr-FR')).toMatch(/examen/); expect(l.llm.seen.at(-1).lang).toBe('fr');
  await l.api['settings.set']({ voice: { engine: 'api', lang: 'fr-FR', providerId: 'arena', model: 'mode-texte' } }); await expect(l.api['speech.transcribe'](b, 'fr-FR')).rejects.toMatchObject({ message: expect.stringContaining('n’a pas pu transcrire'), hint: expect.stringContaining('ne comprend pas l’audio') });
  await l.api['settings.set']({ voice: { engine: 'local', lang: 'fr-FR', model: 'whisper-1' } }); expect((await l.api['speech.state']()).ready).toBe(false); await expect(l.api['speech.transcribe'](b, 'fr-FR')).rejects.toBeTruthy();
  expect((await fs.readdir(path.join(l.dir, 'modeles-voix')).catch(() => [])).filter(f => f.endsWith('.wav'))).toEqual([]); await l.close();
});
test('transcription bloquée : délai maximum, message clair, puis nouvel essai', async () => {
  expect(patience(5)).toBe(120); expect(patience(60)).toBe(240); expect(span(3, false)).toBe(1500); expect(span(3, true)).toBe(768); expect(span(15, true)).toBeGreaterThanOrEqual(15 * 50 + 128); expect(span(28, true)).toBe(1500); expect([1, 2, 4, 8, 16].map(threads)).toEqual([1, 2, 3, 6, 8]);
  const l = await lab(() => ({ text: 'ok' }), undefined, { voice: { engine: 'api', lang: 'fr-FR', providerId: 'arena', model: 'whisper-1', chosen: true } }), b = Buffer.from(wav(pcm(() => 1, 1))).toString('base64'), real = l.host.fetch;
  l.s.speech.patience = () => 1; (l.host as any).fetch = () => new Promise(() => {}); const t = Date.now(); await expect(l.api['speech.transcribe'](b, 'fr-FR')).rejects.toMatchObject({ code: 'speech_slow', message: expect.stringContaining('pas terminée après 1 secondes'), hint: expect.stringContaining('enregistrement est gardé') }); expect(Date.now() - t).toBeLessThan(5000);
  expect(l.events.some(([k, d]) => k === 'speech' && d.type === 'work' && d.max === 1)).toBe(true); expect(l.events.filter(([k]) => k === 'speech').at(-1)![1].type).toBe('worked');
  (l.host as any).fetch = real; expect(await l.api['speech.transcribe'](b, 'fr-FR')).toMatch(/examen/); await l.close();
});
test('modèle vocal : téléchargement repris après une coupure, empreinte contrôlée', async () => {
  const data = Buffer.alloc(3_000_000, 7), l = await lab(() => ({ text: 'ok' })); let n = 0; const ranges: any[] = [];
  const srv = http.createServer((q, r) => { n++; ranges.push(q.headers.range); const a = Number(/bytes=(\d+)-/.exec(q.headers.range ?? '')?.[1] ?? 0); r.writeHead(a ? 206 : 200, { 'content-length': data.length - a, ...(a ? { 'content-range': `bytes ${a}-${data.length - 1}/${data.length}` } : {}) }); if (n === 1) { r.write(data.subarray(0, 1_000_000)); setTimeout(() => r.destroy(), 100); } else r.end(data.subarray(a)); }); await new Promise<void>(z => srv.listen(0, '127.0.0.1', z));
  l.s.speech.base = `http://127.0.0.1:${(srv.address() as any).port}/`; Object.assign(LOCAL.base, { size: data.length, sha256: createHash('sha256').update(data).digest('hex') });
  await l.api['speech.install']('base'); expect(n).toBe(2); expect(ranges[1]).toMatch(/bytes=\d{5,}-/); expect((await l.api['speech.state']()).models.find(m => m.id === 'base')!.installed).toBe(true); expect(l.events.some(([k, d]) => k === 'speech' && d.type === 'installed')).toBe(true);
  await l.api['speech.remove']('base'); LOCAL.base.sha256 = '0'.repeat(64); await expect(l.api['speech.install']('base')).rejects.toMatchObject({ message: expect.stringContaining('abîmé') }); expect(existsSync(path.join(l.dir, 'modeles-voix', LOCAL.base.file))).toBe(false); srv.close(); await l.close();
}, 30_000);
test('Excel et PowerPoint : cellules, feuilles et diapositives lues', async () => {
  const x = Buffer.from(zipSync({ 'xl/workbook.xml': strToU8('<workbook xmlns:r="r"><sheets><sheet name="Notes 3e" sheetId="1" r:id="rId1"/></sheets></workbook>'), 'xl/_rels/workbook.xml.rels': strToU8('<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>'), 'xl/sharedStrings.xml': strToU8('<sst><si><t>Élève</t></si><si><r><t>Aïcha </t></r><r><t>&amp; Bio</t></r></si></sst>'), 'xl/worksheets/sheet1.xml': strToU8('<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="inlineStr"><is><t>Note</t></is></c></row><row r="2"><c r="A2" t="s"><v>1</v></c><c r="C2"><f>A1*2</f><v>17.5</v></c></row></sheetData></worksheet>') })), t = officeText('.xlsx', x)!;
  expect(t).toContain('Notes 3e'); expect(t).toContain('Élève'); expect(t).toContain('Aïcha & Bio'); expect(t).toContain('17.5');
  const p = Buffer.from(zipSync({ 'ppt/slides/slide2.xml': strToU8('<p><a:p><a:r><a:t>Deux</a:t></a:r></a:p></p>'), 'ppt/slides/slide1.xml': strToU8('<p><a:p><a:r><a:t>Un</a:t></a:r></a:p></p>') })), s = officeText('.pptx', p)!; expect(s.indexOf('Un')).toBeLessThan(s.indexOf('Deux')); expect(officeText('.txt', x)).toBeUndefined(); expect(() => officeText('.xls', x)).toThrow();
  const l = await lab(() => ({ text: 'ok' })); expect((await l.api['attachment.read']('notes.xlsx', x.toString('base64'))).data).toContain('17.5'); await expect(l.api['attachment.read']('casse.xlsx', Buffer.from('PK abc').toString('base64'))).rejects.toBeTruthy(); await l.close();
});
