// Essai des installateurs réels sous Windows. Trois versions : celle que les utilisateurs ont (dist-old), la nouvelle (dist), la suivante (dist-next).
//   node scripts/win-e2e.mjs          tout, avec un serveur de mise à jour local : rien n'est publié
//   node scripts/win-e2e.mjs github   après publication : la version précédente, intacte, se met à jour depuis GitHub
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
const L = process.env.LOCALAPPDATA, dir = path.join(L, 'Programs', 'Agent Studio'), exe = path.join(dir, 'Agent Studio.exe'), data = path.join(process.env.APPDATA, 'Agent Studio', 'donnees'), out = 'captures'; mkdirSync(out, { recursive: true });
const wait = ms => new Promise(r => setTimeout(r, ms)), say = t => console.log(`::notice title=essai::${t}`), done = []; const ok = (c, t) => { if (!c) throw new Error(t); done.push(t); console.log('ok', t); };
const until = async (f, ms, what) => { const e = Date.now() + ms; for (;;) { const r = await Promise.resolve().then(f).catch(() => 0); if (r) return r; if (Date.now() > e) throw new Error(`Attendu : ${what}`); await wait(400); } };
const kill = () => { try { execFileSync('taskkill', ['/IM', 'Agent Studio.exe', '/F', '/T'], { stdio: 'ignore' }); } catch { /* déjà fermée */ } };
const mock = spawn(process.execPath, ['out/harness/mock.cjs'], { stdio: 'inherit' });
const walk = d => readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
let b, p, n = 0; const errors = [];
async function launch() { const c = spawn(exe, ['--remote-debugging-port=9222'], { stdio: 'ignore', detached: true }); c.unref(); b = await until(() => puppeteer.connect({ browserURL: 'http://127.0.0.1:9222', defaultViewport: null }), 60_000, 'démarrage'); p = await until(async () => (await b.pages()).find(x => x.url().startsWith('app://studio')), 20_000, 'fenêtre'); p.on('pageerror', e => errors.push(e.message)); p.on('console', m => m.type() === 'error' && errors.push(m.text())); p.on('dialog', d => d.accept()); }
const shot = async t => { await wait(500); const s = await p.evaluate(() => ({ w: innerWidth, h: innerHeight })); await p.screenshot({ path: path.join(out, `${++n}-${t}.jpg`), type: 'jpeg', quality: 48, clip: { x: 0, y: 0, width: s.w, height: s.h, scale: Math.min(1, 900 / s.w) } }).catch(e => console.log('capture', e.message)); };
const text = t => until(() => p.evaluate(t => document.body.innerText.includes(t), t), 90_000, `texte « ${t} »`);
const click = async t => { await until(() => p.evaluate(t => { const e = [...document.querySelectorAll('button')].filter(e => e.offsetParent && !e.disabled && (e.textContent.trim().startsWith(t) || e.getAttribute('aria-label') === t || e.title.startsWith(t))).at(-1); e?.click(); return !!e; }, t), 15_000, `bouton « ${t} »`); await wait(400); };
const api = (name, ...a) => p.evaluate((n, a) => window.studio.call(n, a).then(r => { if (r.e) throw new Error(r.e.message); return r.v; }), name, a);
const ask = async t => { await p.focus('#composer'); await p.type('#composer', t); await p.keyboard.press('Enter'); };
const github = process.argv[2] === 'github', setup = d => { const f = readdirSync(d).find(f => f.endsWith('.exe')); return { file: path.resolve(d, f), v: /-(\d+\.\d+\.\d+)\.exe$/.exec(f)[1], dir: d }; };
const KEY = 'sk-secret-essai-1234567890', yml = path.join(dir, 'resources', 'app-update.yml'), upCache = path.join(L, 'agent-studio-updater');
const ver = () => { try { return execFileSync('powershell.exe', ['-NoProfile', '-Command', `(Get-Item '${exe}').VersionInfo.ProductVersion`], { encoding: 'utf8' }).trim().split('.').slice(0, 3).join('.'); } catch { return ''; } };
const alive = () => execFileSync('tasklist', ['/FI', 'IMAGENAME eq Agent Studio.exe', '/NH'], { encoding: 'utf8' }).includes('Agent Studio');
const newChat = async () => { await p.keyboard.down('Control'); await p.keyboard.press('n'); await p.keyboard.up('Control'); await text('que faut-il faire'); };
const accept = () => p.evaluate(() => { clearInterval(window.__a); window.__a = setInterval(() => document.querySelector('.ask .btn.main')?.click(), 250); });
const close = async () => { await b.disconnect(); kill(); await wait(1500); };
// Serveur de mise à jour local, avec reprise par morceaux ; « broken » annonce une empreinte fausse, comme un fichier abîmé.
let feed = '', broken = false; const srv = http.createServer((q, r) => { const f = path.join(feed, path.basename(decodeURIComponent(q.url.split('?')[0]))); if (!feed || !existsSync(f)) { r.writeHead(404); return r.end(); } let x = readFileSync(f); if (broken && f.endsWith('latest.yml')) x = Buffer.from(x.toString().replace(/sha512: ..../g, 'sha512: AAAA')); const g = /bytes=(\d+)-(\d+)?/.exec(q.headers.range ?? ''); if (g) { const e = g[2] ? Number(g[2]) : x.length - 1; r.writeHead(206, { 'content-range': `bytes ${g[1]}-${e}/${x.length}` }); return r.end(x.subarray(Number(g[1]), e + 1)); } r.writeHead(200, { 'content-length': x.length }); r.end(x); }).listen(4800);
const local = d => { feed = d; writeFileSync(yml, `provider: generic\nurl: http://127.0.0.1:4800\nupdaterCacheDirName: agent-studio-updater\n`); };
/** Contenu utile à comparer avant et après : réglages, discussions, documents, autorisations, comptes. */
const snapshot = async () => { const s = await api('app.state'), docs = await api('docs.list', s.projects[0].id); return JSON.stringify({ settings: s.settings, sessions: await Promise.all(s.sessions.map(x => api('session.get', x.id).then(y => [y.id, y.title, y.items.length, y.items.at(-1)?.text]))), projects: s.projects.map(x => [x.id, x.name, x.path, x.instructions]), providers: s.providers.map(x => [x.id, x.hasKey]), docs: docs.map(d => [d.id, d.title, d.versions.length]), grants: (await api('grants.list')).map(g => g.id) }); };
/** Redémarre pour de vrai par le bouton, puis vérifie que tout est resté. */
async function update(to, label) {
  const before = await snapshot(), modern = await p.$('.upd .btn.main'); await shot(`proposition-${to.v}`);
  if (modern) { ok(await p.evaluate(() => document.querySelector('.upd').innerText.includes('Redémarrer pour mettre à jour')), `${label} : bouton « Redémarrer pour mettre à jour » affiché`); await p.click('.upd .btn.main'); }
  else { await p.keyboard.down('Control'); await p.keyboard.press(','); await p.keyboard.up('Control'); await click('Données'); await click('Redémarrer et installer'); }
  await b.disconnect().catch(() => {}); await until(() => ver() === to.v, 180_000, `installation de la version ${to.v}`); await until(alive, 60_000, 'redémarrage automatique'); ok(true, `${label} : ${to.v} installée et application relancée seule`);
  await wait(6000); kill(); await wait(1500); const feedYml = readFileSync(yml, 'utf8'); await launch(); await text('que faut-il faire'); ok((await api('app.state')).version === to.v, `${label} : version ${to.v} affichée`);
  const after = await snapshot(); if (after !== before) { console.log(before); console.log(after); } ok(after === before, `${label} : discussions, réglages, projets, documents et autorisations identiques`);
  const s = await api('app.state'), c = await api('provider.connect', s.settings.model.providerId, undefined, 'modele-a'); ok(c.providers.some(x => x.id === s.settings.model.providerId && x.hasKey), `${label} : clé déchiffrée et acceptée`); return feedYml;
}
/** Première utilisation avec la version que les utilisateurs ont déjà. */
async function prepare(old) {
  execFileSync(old.file, ['/S'], { timeout: 180_000 }); await until(() => existsSync(exe), 60_000, 'installation'); ok(ver() === old.v, `version ${old.v} installée sans droits d’administrateur`); const feedYml = readFileSync(yml, 'utf8'); if (!github) local('dist'); await launch(); await text('Décrivez.');
  const r = await api('provider.add', { name: 'Essai', kind: 'openai', baseUrl: 'http://127.0.0.1:4701/v1', key: KEY, model: 'modele-a' }); await api('settings.set', { onboarded: true, theme: 'cahier', userName: 'Camille', school: 'Collège des Palmiers', model: { providerId: r.id, model: 'modele-a' } }); await p.reload(); await text('que faut-il faire'); await accept();
  await ask('Prépare un examen MYP avec son corrigé'); await until(() => p.$('.thread .doc'), 120_000, 'document'); await text('Travail vérifié'); await until(async () => !(await api('app.state')).running.length, 30_000, 'fin de tâche'); return feedYml;
}
try {
  const old = setup('dist-old'), neu = setup('dist'); const first = await prepare(old);
  if (github) {
    say(`source des mises à jour de la version ${old.v} : ${first.replace(/\s+/g, ' ')}`); await until(async () => (await api('update.state')).status === 'ready', 420_000, 'mise à jour trouvée sur GitHub et téléchargée'); ok((await api('update.state')).version === neu.v, `version ${neu.v} trouvée seule sur GitHub`); await update(neu, `${old.v} → ${neu.v} par GitHub`);
  } else {
    const next = setup('dist-next');
    // 1. La version déjà installée chez l'utilisateur passe à la nouvelle, sans aucun clic avant la proposition.
    await until(async () => (await api('update.state')).status === 'ready', 180_000, 'mise à jour téléchargée seule'); const target = await update(neu, `${old.v} → ${neu.v}`); ok(target.includes(`repo: ${process.env.DEPOT.split('/')[1]}`) && target.includes('provider: github'), `la version ${neu.v} cherchera ses mises à jour dans ${process.env.DEPOT}`);
    // 2. Usage complet de la nouvelle version.
    ok(await p.evaluate(() => typeof require === 'undefined' && typeof process === 'undefined'), 'interface isolée du système');
    const bad = await p.evaluate(() => window.studio.call('provider.connect', ['arena', 'sk-fausse-cle-000000000000'])); say(`Arena avec une fausse clé : ${bad.e?.code} / ${bad.e?.message}`); const bad2 = await p.evaluate(() => window.studio.call('provider.connect', ['openrouter', 'sk-or-v1-fausse-cle-000000'])); say(`OpenRouter avec une fausse clé : ${bad2.e?.code} / ${bad2.e?.message}`);
    ok(bad.e?.code === 'key_refused' && bad2.e?.code === 'key_refused', 'les vrais services Arena et OpenRouter refusent clairement une fausse clé');
    ok(!walk(path.join(process.env.APPDATA, 'Agent Studio')).some(f => { try { return readFileSync(f).includes(KEY); } catch { return false; } }), 'clé absente en clair de tout le dossier de données'); await shot('bureau');
    await accept(); await newChat(); await ask('Crée un site pour mon école'); await text('Travail vérifié'); await click('Aperçu'); await wait(1500); await shot('site');
    const proj = (await api('app.state')).projects[0]; ok(existsSync(path.join(proj.path, 'index.html')), 'site écrit dans Documents'); const ses = await api('session.get', (await api('app.state')).sessions[0].id), chk = ses.items.find(i => i.name === 'preview_check'), cmd = ses.items.find(i => i.name === 'run_command'); ok(chk.status === 'ok' && chk.image?.length > 5000 && /palmiers/.test(chk.output), 'contrôle de l’aperçu avec capture'); ok(cmd.status === 'ok' && /v\d+/.test(cmd.output), 'commande exécutée');
    await p.keyboard.down('Control'); await p.keyboard.press('n'); await p.keyboard.up('Control'); await text('que faut-il faire'); await ask('Prépare un examen MYP avec son corrigé'); await until(() => p.$('.thread .doc'), 120_000, 'document'); await text('Travail vérifié'); await p.click('.thread .doc'); await text('7 calculs vérifiés sur 7'); await click('Pages'); await wait(2500); await shot('document'); const docs = walk(path.join(proj.path, 'Documents')); ok(docs.filter(f => /\.pdf$/.test(f)).length === 4 && docs.filter(f => /\.docx$/.test(f)).length === 4, 'sujet et corrigé en PDF et Word, sans toucher à ceux d’avant la mise à jour');
    await click('Terminal'); await wait(3500); await p.keyboard.type('echo "ok-$(40+2)"'); await p.keyboard.press('Enter'); await wait(2500); await shot('terminal'); const t = await p.evaluate(() => document.querySelector('.xterm-rows')?.textContent ?? ''); ok(t.includes('ok-42'), 'terminal PowerShell');
    const v = await p.evaluate(() => window.studio.call('voice.start', [])); await wait(4000); await api('voice.stop'); say(`dictée sans microphone : ${JSON.stringify(v)} ; ${await p.evaluate(() => [...document.querySelectorAll('.toast')].map(x => x.innerText).join(' | '))}`);
    // 3. La mise à jour suivante doit marcher aussi : sinon les utilisateurs resteraient bloqués sur cette version.
    await close(); rmSync(path.join(upCache, 'pending'), { recursive: true, force: true }); local('dist-next'); broken = true; await launch(); await until(async () => (await api('update.state')).status === 'error', 180_000, 'refus du fichier abîmé'); const e = (await api('update.state')).error; ok(/abîmé/.test(e) && ver() === neu.v, 'fichier de mise à jour abîmé : refusé, version inchangée');
    broken = false; await api('update.check'); await until(() => p.$('.upd .btn.main'), 180_000, 'proposition'); await newChat(); await ask('Travaille longtemps'); await until(async () => (await api('app.state')).running.length, 20_000, 'tâche longue'); const refus = await p.evaluate(() => window.studio.call('update.install', [])); ok(refus.e?.code === 'busy', 'pas de redémarrage pendant une tâche'); await p.click('.stop'); await until(async () => !(await api('app.state')).running.length, 20_000, 'arrêt'); await wait(1500); await update(next, `${neu.v} → ${next.v}`);
    // 4. Hors ligne, l'application s'ouvre normalement ; désinstaller garde les données.
    await close(); feed = ''; writeFileSync(yml, 'provider: generic\nurl: http://127.0.0.1:9\nupdaterCacheDirName: agent-studio-updater\n'); await launch(); await text('que faut-il faire'); await until(async () => (await api('update.state')).status === 'error', 60_000, 'état hors ligne'); ok(!(await p.$('.upd')), 'sans réseau, l’application s’ouvre normalement');
    await close(); execFileSync(path.join(dir, 'Uninstall Agent Studio.exe'), ['/S'], { timeout: 120_000 }); await until(() => !existsSync(exe), 60_000, 'désinstallation'); ok(existsSync(path.join(data, 'config.json')), 'désinstallation propre, données conservées');
  }
} catch (e) { say(`ÉCHEC : ${e.message}`); await shot('echec').catch(() => {}); process.exitCode = 1; }
for (let i = 0; i < done.length; i += 4) say(done.slice(i, i + 4).join(' ; ')); if (errors.length) say('Erreurs console : ' + [...new Set(errors)].slice(0, 8).join(' | ').slice(0, 3000)); mock.kill(); kill(); process.exit();
