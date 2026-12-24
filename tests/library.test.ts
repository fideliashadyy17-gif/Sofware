import { existsSync, promises as fs } from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';
import { createApi, Studio } from '../src/core/studio';
import { chromiumHost } from '../src/harness/chromium';
import { lab, tmp } from './util';

const b64 = (t: string) => Buffer.from(t).toString('base64');
test('bibliothèque : fichiers joints, projets et anciennes discussions ; ouvrir, réutiliser, supprimer', async () => {
  const l = await lab(() => ({ text: 'ok' })), a = l.api, host = l.host as any, find = async (n: string) => (await a['library.list']()).items.filter(i => i.name === n);
  // Envoi en deux morceaux, puis le même contenu sous un autre nom : une seule copie.
  const t = await a['library.put'](null, 'cours: 1.mp3', b64('son-'), false), id = await a['library.put'](t, 'x', b64('fin'), true); expect(await a['library.put'](null, 'autre.mp3', b64('son-fin'), true)).toBe(id);
  const [son] = await find('cours  1.mp3'); expect(son).toMatchObject({ id: `b:${id}`, kind: 'audio', from: 'joint', size: 7 }); expect((await a['library.list']()).items.filter(i => i.kind === 'audio')).toHaveLength(1);
  expect(Buffer.from((await a['library.read'](son.id, 0)).data, 'base64').toString()).toBe('son-fin'); expect((await a['library.read'](son.id, 4)).data).toBe(b64('fin')); await a['library.show'](son.id); expect(host.opened.at(-1)).toContain('cours  1.mp3');
  // Ancienne discussion : visible si elle date d'avant, sans doublon si la pièce vient déjà de la bibliothèque.
  await l.go('regarde', [{ name: 'vieille.png', kind: 'image', mime: 'image/png', data: b64('PNG') }, { name: 'neuve.png', kind: 'image', mime: 'image/png', data: b64('N'), lib: `b:${id}` }, { name: 'notes.txt', kind: 'text', mime: 'text/plain', data: 'du texte' }]); await l.s.store.flushAll();
  expect(await find('neuve.png')).toHaveLength(0); const [old] = await find('vieille.png'), [txt] = await find('notes.txt'); expect(old).toMatchObject({ kind: 'image', from: 'discussion', where: 'regarde' }); expect(txt.text).toBe(true); expect((await a['library.joined'](txt.id)).data).toBe('du texte');
  await a['library.remove'](old.id); expect(await find('vieille.png')).toHaveLength(0); expect((await a['session.get'](l.sid)).items.some(i => i.type === 'user' && i.attachments?.length === 3)).toBe(true);
  // Projet : ni secrets, ni dossiers techniques, et jamais hors du projet.
  for (const f of ['photo.jpg', 'sous/page.html', 'node_modules/x/lib.js', '.env', 'lance.bat']) { await fs.mkdir(path.dirname(path.join(l.root, f)), { recursive: true }); await fs.writeFile(path.join(l.root, f), 'x'); }
  const names = (await a['library.list']()).items.filter(i => i.from === 'projet').map(i => i.name).sort(); expect(names).toEqual(['lance.bat', 'page.html', 'photo.jpg']); await expect(a['library.read'](`p:${l.project.id}:../../secrets.json`, 0)).rejects.toThrow(/en dehors/); await expect(a['library.read'](`p:${l.project.id}:.env`, 0)).rejects.toThrow(); await expect(a['library.show']('b:../x')).rejects.toThrow();
  // Un programme n'est jamais lancé : son dossier s'ouvre.
  const run: string[] = [], dir: string[] = []; Object.assign(host, { openPath: async (p: string) => { run.push(p); }, showInFolder: (p: string) => { dir.push(p); } }); await a['library.show'](`p:${l.project.id}:lance.bat`); expect([run.length, dir.length]).toEqual([0, 1]);
  await a['library.remove'](`p:${l.project.id}:photo.jpg`); expect(host.trashed.at(-1)).toContain('photo.jpg'); expect(await find('photo.jpg')).toHaveLength(0); await a['library.remove'](son.id); expect(host.trashed.at(-1)).toContain('1.mp3'); expect(await find('cours  1.mp3')).toHaveLength(0);
  await l.close();
}, 60_000);

test('bibliothèque : dans la sauvegarde, puis retrouvée après restauration', async () => {
  const l = await lab(() => ({ text: 'ok' })), zip = path.join(await tmp(), 's.zip'); Object.assign(l.host, { saveAs: async () => zip, pickFiles: async () => [zip] }); const id = await l.api['library.put'](null, 'photo.png', b64('image'), true), cle = await l.api['library.put'](null, 'cle.txt', b64('sk-secret-tres-long-123456'), true); await l.api['data.export']();
  await fs.rm(l.s.library.dir(), { recursive: true }); const i = (await l.api['data.inspect']())!; await l.api['data.restore'](i.token, { settings: true }); const ids = (await l.api['library.list']()).items.map(x => x.id); expect(ids).toContain(`b:${id}`); expect(ids).not.toContain(`b:${cle}`); await l.close();
}, 60_000);

test('nouveau nom : l’ancien nom par défaut change, un nom choisi reste, le reste est intact', async () => {
  for (const [old, now] of [['Agent Studio', 'Agent MKDD'], ['Mon assistant', 'Mon assistant']]) {
    const dir = await tmp(), docs = await tmp(), s = new Studio(chromiumHost(docs), dir); await s.init(); const a = createApi(s), ses = await a['session.create'](s.store.config.projects[0].id); await a['settings.set']({ appName: old, userName: 'Camille', onboarded: true, theme: 'nuit' } as any); await s.vault.set('key:arena', 'sk-abc'); await s.dispose(); const before = JSON.parse(await fs.readFile(path.join(dir, 'config.json'), 'utf8'));
    const n = new Studio(s.host, dir); await n.init(); expect(n.store.config.settings).toEqual({ ...before.settings, appName: now }); expect(n.vault.get('key:arena')).toBe('sk-abc'); expect(n.store.config.projects).toEqual(before.projects); expect(existsSync(path.join(docs, 'Agent Studio', 'Espace personnel'))).toBe(true); expect(ses.id).toBeTruthy(); await n.dispose();
  }
}, 60_000);
