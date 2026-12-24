// Le noyau Android de bout en bout, sans interface. Usage : NODE18=<chemin> node scripts/android-node.mjs
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { call, check, dir, end, log, raw, token } from './phone-lab.mjs';
try {
  const st = await call('app.state'); check('Démarrage', st.phone && st.encryption && st.projects.length === 1, log.trim());
  check('Mauvais jeton refusé', (await raw({ t: 'x', name: 'app.state', args: [] })).status === 403); check('Autre page refusée', (await raw({ t: token, name: 'app.state', args: [] }, 'http://127.0.0.1:9')).status === 403);
  const pj = st.projects[0].id; await call('files.write', pj, 'index.html', '<h1>Élève été</h1>'); const u = await call('preview.start', pj); check('Aperçu', (await (await fetch(u)).text()).includes('Élève été'));
  // Une vraie tâche de l'agent, avec le faux service d'IA : examen, PDF, Word, sommaire, calculs.
  const r = await call('provider.addKey', { key: 'sk-essai-123456', baseUrl: 'http://127.0.0.1:4711/v1', name: 'Essai' }); check('Ajout d’une API', r.count > 0); await call('settings.set', { model: { providerId: r.id, model: r.model } }); await call('access.set', 'full', undefined, true);
  check('Clé chiffrée sur le disque', !readFileSync(path.join(dir, 'donnees/secrets.json'), 'utf8').includes('sk-essai'));
  const s = await call('session.create', pj); await call('agent.send', s.id, 'Crée un examen MYP sur Pythagore'); for (let i = 0; i < 240 && (i < 4 || (await call('app.state')).running.length); i++) await new Promise(r => setTimeout(r, 250));
  const docs = await call('docs.list', pj), v = docs[0]?.versions.at(-1); if (!v) console.log(JSON.stringify((await call('session.get', s.id)).items.slice(-4)).slice(0, 1500)); check('Examen en PDF et Word', v?.files.length === 4 && v.report.pages > 1, JSON.stringify(v?.report ?? {}).slice(0, 300));
  const text = await call('attachment.read', 'x.pdf', readFileSync(v.files.find(f => f.endsWith('.pdf'))).toString('base64')); check('Lecture du PDF', /Page 1/.test(text.data) && text.data.length > 400, text.data.slice(0, 120).replace(/\s+/g, ' ')); const w = await call('attachment.read', 'x.docx', readFileSync(v.files.find(f => f.endsWith('.docx'))).toString('base64')); check('Lecture du Word', w.data.length > 300);
  await call('bank.save', { level: 'MYP 3', subject: 'Maths', chapter: 'Éléments', lang: 'fr', blocks: [{ type: 'question', text: 'Combien font 2+3 ?', marks: 1, answer: '5', checks: [{ expr: '2+3', expected: '5' }] }] }); check('Banque de questions', (await call('bank.list')).length === 1);
  check('Bibliothèque', (await call('library.list')).items.some(i => i.id.startsWith('d:'))); await call('usage.stats'); await call('journal.list');
} catch (e) { check('Parcours', false, e.stack); }
await end();
