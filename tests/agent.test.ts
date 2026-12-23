import { afterAll, afterEach, expect, test } from 'vitest';
import { existsSync, promises as fs } from 'node:fs';
import path from 'node:path';
import { classifyCommand, isSensitive } from '../src/core/permissions';
import { httpError } from '../src/core/providers';
import { closeBrowser } from '../src/harness/chromium';
import { lastText } from '../src/harness/mock-llm';
import { Store } from '../src/core/store';
import { isWin } from '../src/core/util';
import { lab, tmp } from './util';
let L: Awaited<ReturnType<typeof lab>> | undefined; afterEach(async () => { await L?.close(); L = undefined; }); afterAll(closeBrowser);
const read = (f: string) => fs.readFile(f, 'utf8');

test('les commandes dangereuses sont reconnues', () => {
  const d = (c: string) => classifyCommand(c).danger;
  for (const c of ['rm -rf x', 'del /q a.txt', 'git reset --hard', 'echo a && rmdir /s /q b', 'powershell Remove-Item x', 'r^m x', 'git clean -fd', 'dir & erase b']) expect([c, d(c)]).toEqual([c, 'delete']);
  for (const c of ['npm install react', 'npm i', 'npm ci', 'npx create-vite', 'py -m pip install x', 'winget install x', 'yarn', 'yarn add a', 'choco install git', 'npm --silent install']) expect([c, d(c)]).toEqual([c, 'install']);
  for (const c of ['reg add HKCU\\x', 'schtasks /create', 'setx PATH x', 'shutdown /s', 'taskkill /im x', 'netsh wlan']) expect([c, d(c)]).toEqual([c, 'system']);
  for (const c of ['git push origin x', 'npm publish', 'npx vercel --prod', 'gh release create']) expect(['publish', 'install']).toContain(d(c));
  for (const c of ['node -e "x"', 'python -c "import os"', 'curl http://x', 'powershell -enc AAA', 'cmd /c x', 'bash x.sh']) expect([c, d(c)]).toEqual([c, 'opaque']);
  for (const c of ['npm test', 'npm run build', 'node app.js', 'git status', 'python main.py', 'tsc --noEmit', 'dir']) expect([c, d(c)]).toEqual([c, undefined]);
  expect(classifyCommand('npm run build').key).toBe('npm run build'); expect(classifyCommand('npm run build && node x').key).toMatch(/^=/); expect(classifyCommand('node a.js').key).toBe('=node a.js');
  expect(['.env', 'a/.env.local', 'C:\\u\\.ssh\\id_rsa', 'cle.pem'].every(isSensitive)).toBe(true); expect(['.env.example', 'src/env.ts', 'keyboard.ts'].some(isSensitive)).toBe(false);
});

test('messages d’erreur clairs, sans fuite de clé', () => {
  const p = { name: 'Arena' }, c = (s: number, b: any) => httpError(p, s, JSON.stringify(b)).code;
  expect(c(401, { error: { code: 'invalid_or_inactive_api_key', message: 'x' } })).toBe('key_refused'); expect(c(402, { error: { code: 'out_of_credits', message: 'x' } })).toBe('no_credit'); expect(c(429, { error: { code: 'insufficient_quota' } })).toBe('no_credit');
  expect(c(429, { error: { code: 'rate_limit_exceeded' } })).toBe('rate_limit'); expect(c(400, { error: { message: 'Your credit balance is too low' } })).toBe('no_credit'); expect(c(503, 'oops')).toBe('server'); expect(c(400, { error: { code: 'unsupported_model', message: 'no' } })).toBe('model');
  expect(httpError(p, 402, JSON.stringify({ error: { code: 'paid_credits_required', billing_url: 'https://a/b' } })).toPublic()).toMatchObject({ url: 'https://a/b', message: expect.stringContaining('Arena Auto') });
});

test('tâche complète : planifier, écrire, tester, corriger, conclure', async () => {
  const cmd = 'node test.js';
  L = await lab(({ messages, n }) => {
    const l = lastText(messages);
    if (n === 1) return { text: 'Je prépare un plan.', tools: [{ name: 'update_plan', args: { tasks: [{ title: 'Écrire', status: 'doing' }, { title: 'Tester', status: 'todo' }] } }] };
    if (n === 2) return { tools: [{ name: 'write_file', args: { path: 'somme.js', content: 'module.exports=(a,b)=>a-b\n' } }, { name: 'write_file', args: { path: 'test.js', content: "const s=require('./somme');if(s(2,3)!==5){console.log('ÉCHEC é');process.exit(1)}console.log('réussi')\n" } }] };
    if (n === 3) return { tools: [{ name: 'run_command', args: { command: cmd } }] };
    if (n === 4) { expect(l).toMatch(/Code de sortie : 1/); expect(l).toMatch(/ÉCHEC é/); return { tools: [{ name: 'edit_file', args: { path: 'somme.js', old_text: 'a-b', new_text: 'a+b' } }] }; }
    if (n === 5) return { tools: [{ name: 'run_command', args: { command: cmd } }] };
    if (n === 6) { expect(l).toMatch(/réussi/); return { text: 'Terminé.' }; } // le plan n'est pas à jour : relance attendue
    if (n === 7) { expect(l).toMatch(/Contrôle automatique.*Tester/s); return { tools: [{ name: 'update_plan', args: { tasks: [{ title: 'Écrire', status: 'done' }, { title: 'Tester', status: 'done' }] } }] }; }
    return { text: 'Tout est **vérifié**.' };
  }, () => 'project');
  const items = await L.go('Crée une fonction somme'); expect(items.filter(i => i.type === 'tool').map((i: any) => i.status)).toEqual(['ok', 'ok', 'ok', 'ok', 'ok']);
  expect(await read(path.join(L.root, 'somme.js'))).toMatch('a+b'); expect(L.asked.map(a => a.action)).toEqual(['write', 'command']); // « Pour ce projet » : jamais redemandé
  expect(L.s.store.config.grants).toHaveLength(2); const sum: any = items.at(-1); expect(sum).toMatchObject({ type: 'summary', changes: 2 }); expect(sum.usage.cost).toBeCloseTo(8 * (1000 * 1e-6 + 50 * 2e-6), 6);
  // Annuler une modification, puis tout.
  const ch = await L.api['changes.list'](L.sid); expect(ch).toHaveLength(3); await expect(L.api['changes.toggle'](ch[0].id)).rejects.toThrow(/encore changé/);
  await L.api['changes.toggle'](ch[2].id); expect(await read(path.join(L.root, 'somme.js'))).toMatch('a-b'); await L.api['changes.toggle'](ch[2].id); expect(await read(path.join(L.root, 'somme.js'))).toMatch('a+b');
  expect(await L.api['changes.undoAll'](L.sid, null)).toEqual({ undone: 3, failed: [] }); expect(existsSync(path.join(L.root, 'somme.js'))).toBe(false);
  // Révoquer : la question revient.
  for (const g of [...await L.api['grants.list']()]) await L.api['grants.revoke'](g.id); expect(await L.api['grants.list']()).toHaveLength(0);
  // Aucune clé sur le disque ni dans le journal.
  await L.s.store.flushAll(); const all = (await fs.readdir(L.dir, { recursive: true, withFileTypes: true })).filter(f => f.isFile()); for (const f of all) expect((await fs.readFile(path.join(f.parentPath, f.name))).includes('sk-secret-tres-long')).toBe(false);
});

test('refus, suppression toujours confirmée, annulation d’une commande', async () => {
  L = await lab(({ messages, n }) => n === 1 ? { tools: [{ name: 'delete_file', args: { path: 'a.txt' } }] } : n === 2 ? { tools: [{ name: 'delete_file', args: { path: 'c.txt' } }] } : n === 0 ? { text: 'ok' } : n === 3 ? (expect(lastText(messages)).toMatch(/REFUSÉ/), { tools: [{ name: 'run_command', args: { command: isWin ? 'echo neuf> b.txt' : 'echo neuf > b.txt' } }, { name: 'read_file', args: { path: '../secret.txt' } }, { name: 'read_file', args: { path: '.env' } }, { name: 'write_file', args: { path: '../dehors.txt', content: 'x' } }] }) : { text: 'Fini.' },
    p => (p.danger === 'delete' && L!.asked.length === 1 ? 'project' : p.danger ? 'deny' : p.detail.includes('secret') ? 'deny' : 'project'));
  await fs.writeFile(path.join(L.root, 'a.txt'), 'précieux'); await fs.writeFile(path.join(L.root, 'c.txt'), 'c'); await fs.writeFile(path.join(L.root, 'b.txt'), 'ancien'); await fs.writeFile(path.join(L.root, '.env'), 'K=1');
  const it = await L.go('x'); expect(L.asked[0].danger).toBe('delete'); expect(L.asked[1].danger).toBe('delete'); // « Pour ce projet » n'est jamais retenu
  expect(L.s.store.config.grants.some(g => g.label.includes('a.txt'))).toBe(false); expect(it.filter(i => i.type === 'tool').map((i: any) => i.status)).toEqual(['ok', 'denied', 'ok', 'denied', 'denied', 'denied']);
  expect(existsSync(path.join(L.root, '..', 'dehors.txt'))).toBe(false); const c = await L.api['changes.list'](L.sid); expect(c.map(x => [path.basename(x.path), x.via])).toEqual([['a.txt', 'outil'], ['b.txt', 'commande']]);
  await L.api['changes.undoAll'](L.sid, null); expect(await read(path.join(L.root, 'a.txt'))).toBe('précieux'); expect(await read(path.join(L.root, 'b.txt'))).toBe('ancien');
  const j = await L.api['journal.list'](); expect(j.some(e => e.result === 'denied')).toBe(true); expect(j.some(e => e.kind === 'annulation')).toBe(true);
});

test('Arrêter interrompt le modèle, les commandes et les demandes en attente', async () => {
  L = await lab(({ n, messages }) => n === 1 ? { tools: [{ name: 'run_command', args: { command: 'node lent.js' } }] } : n === 2 ? { hang: true } : { text: messages.filter(m => m.role === 'tool').every(m => m.content) ? 'Reprise.' : '?' }, () => 'once');
  await fs.writeFile(path.join(L.root, 'lent.js'), "setTimeout(()=>require('fs').writeFileSync('trop-tard.txt','x'),3500);setInterval(()=>{},1e3)");
  const t0 = Date.now(), p = L.go('lent'); await new Promise(r => setTimeout(r, 900)); expect(L.s.agent.running()).toEqual([L.sid]); await L.api['agent.stop'](L.sid); let it = await p; expect(Date.now() - t0).toBeLessThan(3400); expect(it.some(i => i.type === 'notice' && i.code === 'aborted')).toBe(true);
  await new Promise(r => setTimeout(r, 3200)); expect(existsSync(path.join(L.root, 'trop-tard.txt'))).toBe(false);
  const q = L.go('encore'); await new Promise(r => setTimeout(r, 300)); await L.api['agent.stop'](); await q; it = await L.go('reprends'); expect(it.at(-2)).toMatchObject({ type: 'assistant', text: 'Reprise.' });
});

test('budget, nouvelle tentative, flux coupé, arguments tronqués', async () => {
  L = await lab(({ n, messages }) => n === 1 ? { status: 429, headers: { 'retry-after': '0' } } : n === 2 ? { text: '', tools: [{ name: 'write_file', args: {} }], rawArgs: '{"path":"a.txt","content":"abc' } : n === 3 ? (expect(lastText(messages)).toMatch(/coupés/), expect(JSON.parse(messages.at(-2).tool_calls[0].function.arguments)).toEqual({}), { text: 'Bien.' }) : n === 4 ? { text: 'début de réponse', cut: true } : { text: 'suite' });
  let it = await L.go('a'); expect(it.some(i => i.type === 'notice' && /Nouvel essai/.test(i.text))).toBe(true); expect(it.at(-2)).toMatchObject({ text: 'Bien.' });
  it = await L.go('b'); expect(it.some(i => i.type === 'notice' && i.code === 'network') || it.some(i => i.type === 'assistant' && i.text === 'suite')).toBe(true);
  await L.api['settings.set']({ budget: { taskUsd: 0.0001, monthUsd: 0, taskTokens: 0 } }); it = await L.go('c'); expect(it.at(-2)).toMatchObject({ code: 'budget' });
  await L.api['settings.set']({ budget: { taskUsd: 0, monthUsd: 0.0005, taskTokens: 0 } }); it = await L.go('d'); expect(it.at(-2)).toMatchObject({ code: 'budget', text: expect.stringContaining('mois') });
});

test('équipe : le vérificateur contrôle, sans pouvoir écrire, puis le producteur corrige', async () => {
  let rev = 0;
  L = await lab(({ system, tools, messages, n }) => {
    if (/VÉRIFICATEUR/.test(system)) { expect(tools).not.toContain('write_file'); expect(tools).toContain('verdict'); if (/Contrôle|Demande initiale/.test(lastText(messages))) return { tools: [{ name: 'read_file', args: { path: 'p.txt' } }] }; return ++rev === 1 ? { tools: [{ name: 'verdict', args: { approved: false, problems: ['Le texte est faux'], summary: 'À corriger' } }] } : { tools: [{ name: 'verdict', args: { approved: true, summary: 'Conforme' } }] }; }
    if (n === 1) return { tools: [{ name: 'write_file', args: { path: 'p.txt', content: 'faux' } }] }; const l = lastText(messages);
    if (/sans vérifier/.test(l)) return { text: 'Rien à exécuter.' }; if (/défauts/.test(l)) return { tools: [{ name: 'write_file', args: { path: 'p.txt', content: 'juste' } }] }; return { text: 'Fait.' };
  }, () => 'project', { team: true });
  const it = await L.go('écris'); expect(it.filter(i => i.type === 'review').map((i: any) => i.approved)).toEqual([false, true]); expect(await read(path.join(L.root, 'p.txt'))).toBe('juste');
});

test('Anthropic : flux, outils et images', async () => {
  L = await lab(() => ({ text: 'x' })); const { mockLlm } = await import('../src/harness/mock-llm');
  const an = await mockLlm(({ messages, n }) => { if (n === 1) return { text: 'Je lis.', tools: [{ name: 'list_files', args: {} }] }; if (n === 2) { expect(messages.map(m => m.role)).toEqual(['user', 'assistant', 'user']); expect(messages[0].content[1].type).toBe('image'); expect(messages[2].content[0].type).toBe('tool_result'); } return { text: 'Vu.' }; });
  const r = await L.api['provider.add']({ name: 'Mon Claude', kind: 'anthropic', baseUrl: an.url, key: 'cle-anthropic-1234567', model: 'modele-a' }); await L.api['settings.set']({ model: { providerId: r.id, model: 'modele-a' } });
  const it = await L.go('regarde', [{ name: 'a.png', kind: 'image', mime: 'image/png', data: 'iVBORw0KGgo=' }]); expect(it.at(-2)).toMatchObject({ type: 'assistant', text: 'Vu.' }); an.close();
  await expect(L.api['provider.connect'](r.id, 'mauvaise-cle')).rejects.toMatchObject({ code: 'network' }); await expect(L.api['provider.connect']('arena', 'mauvaise-cle')).rejects.toMatchObject({ code: 'key_refused' });
  await expect(L.api['provider.add']({ name: 'x', kind: 'openai', baseUrl: 'http://exemple.com/v1', key: 'k' })).rejects.toThrow(/https/);
});

test('mémoire, consignes et question à l’utilisateur', async () => {
  L = await lab(({ n, system, messages }) => { if (n === 1) { expect(system).toMatch(/Toujours vouvoyer/); return { tools: [{ name: 'remember', args: { note: 'Le client aime le vert' } }, { name: 'ask_user', args: { question: 'Quelle couleur ?', options: ['Vert', 'Bleu'] } }] }; } if (n === 2) expect(lastText(messages)).toMatch(/Vert/); if (n === 3) expect(system).toMatch(/aime le vert/); return { text: 'ok' }; });
  await L.api['project.update'](L.project.id, { instructions: 'Toujours vouvoyer' }); await L.go('a'); const it = await L.go('b'); expect(it.some(i => i.type === 'notice')).toBe(false);
});

test('les données survivent : fichier abîmé, ancienne version, fermeture brutale', async () => {
  const d = await tmp(), a = new Store(d); await a.load(); a.config.settings.userName = 'Camille'; await a.save(); const b = new Store(d); await b.load(); expect(b.config.settings.userName).toBe('Camille');
  const old = JSON.parse(await read(path.join(d, 'config.json'))); delete old.settings.voice; delete old.mcp; old.settings.budget = { taskUsd: 7 }; await fs.writeFile(path.join(d, 'config.json'), JSON.stringify(old)); const c = new Store(d); await c.load(); expect(c.config.settings.budget).toMatchObject({ taskUsd: 7, monthUsd: 20 }); expect(c.config.mcp).toEqual([]);
  await fs.writeFile(path.join(d, 'config.json'), '{"schema":1,"sett'); const e = new Store(d); await e.load(); expect(e.config.settings.userName).toBe('Camille'); expect((await fs.readdir(d)).some(f => f.startsWith('config.illisible'))).toBe(true);
});
test('reprise ciblée : les autres sections du document sont verrouillées', async () => {
  let id = ''; L = await lab(({ n, messages }) => n === 0 ? { text: 'ok' } : n === 1 ? { tools: [{ name: 'document_write_section', args: { document: id, section: { id: 'b', title: 'B', blocks: [{ type: 'text', text: 'pirate' }] } } }, { name: 'document_write_section', args: { document: id, section: { id: 'a', title: 'A', blocks: [{ type: 'text', text: 'corrigé' }] } } }] } : (expect(JSON.stringify(messages)).toMatch(/seules ces sections peuvent changer : a/), { text: 'Fait.' }), () => 'project');
  const m = await L.s.docs.create(L.project.id, L.sid, { kind: 'fiche', lang: 'fr', title: 'Fiche', sections: ['a', 'b'].map(x => ({ id: x, title: x.toUpperCase(), blocks: [{ type: 'text', text: x }] })) }); id = m.id; await L.s.docs.finalize(id, L.root, 'Documents', 'v1', ['pdf']);
  const it = await L.go('plus clair', [], { doc: { id, sections: ['a'] } }); const s = await L.s.docs.spec(id); expect(JSON.stringify(s.sections)).toMatch(/corrigé/); expect(JSON.stringify(s.sections)).not.toMatch(/pirate/); expect(it.some(i => i.type === 'document' && i.version === 2)).toBe(true);
});

test('sauvegarde ZIP : discussions incluses, aucune clé', async () => {
  L = await lab(() => ({ text: 'Bonjour' })); await L.go('Salut à tous'); const f = path.join(await tmp(), 's.zip'); (L.host as any).saveAs = async () => f;
  expect(await L.api['data.export']()).toBe(f); const { unzipSync, strFromU8 } = await import('fflate'), z = unzipSync(new Uint8Array(await fs.readFile(f))), all = Object.values(z).map(b => strFromU8(b)).join('\n');
  expect(Object.keys(z)).toContain('config.json'); expect(all.includes('Salut à tous')).toBe(true); expect(all.includes('sk-secret-tres-long-123456')).toBe(false); expect(Object.keys(z).some(k => /vault|cles|keys|secret/i.test(k))).toBe(false);
});
