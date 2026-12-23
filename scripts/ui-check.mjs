// Parcourt l'interface du banc d'essai et enregistre des captures. Usage : node scripts/ui-check.mjs <dossier>
import { mkdirSync } from 'node:fs';
import { spawn } from 'node:child_process';
import path from 'node:path';
process.env.AWS_LAMBDA_JS_RUNTIME ??= 'nodejs22.x';
const out = process.argv[2] ?? 'out/captures'; mkdirSync(out, { recursive: true });
const chromium = (await import('@sparticuz/chromium')).default, pp = (await import('puppeteer-core')).default;
const srv = spawn(process.execPath, ['out/harness/harness.cjs'], { stdio: ['ignore', 'pipe', 'inherit'] }); await new Promise(r => srv.stdout.on('data', d => { process.stdout.write(d); r(); }));
const b = await pp.launch({ args: [...chromium.args, '--no-sandbox'], executablePath: await chromium.executablePath(), headless: 'shell' }), p = await b.newPage(); const errors = [];
p.on('pageerror', e => errors.push(e.message)); p.on('console', m => m.type() === 'error' && errors.push(m.text())); p.on('dialog', d => d.accept());
await p.setViewport({ width: 1440, height: 900 }); const wait = ms => new Promise(r => setTimeout(r, ms)); let n = 0, ok = 0;
const shot = async name => { await wait(450); await p.screenshot({ path: path.join(out, `${String(++n).padStart(2, '0')}-${name}.png`) }); };
const click = async (t, sel = 'button') => { const h = await p.waitForFunction((t, sel) => [...document.querySelectorAll(sel)].filter(e => e.offsetParent && !e.disabled && (e.textContent.trim() === t || e.getAttribute('aria-label') === t || e.textContent.trim().startsWith(t))).at(-1), { timeout: 15000 }, t, sel).catch(() => { throw new Error('Introuvable : ' + t); }); await h.click(); };
const auto = on => p.evaluate(on => { clearInterval(window.__a); if (on) window.__a = setInterval(() => document.querySelector('.ask .btn.main')?.click(), 150); }, on);
const seen = (t, ms = 30000) => p.waitForFunction(t => document.body.innerText.includes(t), { timeout: ms }, t).catch(() => { throw new Error('Texte attendu : ' + t); });
const check = (c, t) => { if (!c) throw new Error('ÉCHEC : ' + t); ok++; console.log('  ok', t); };
const ask = async t => { await p.click('#composer'); await p.type('#composer', t); await p.keyboard.press('Enter'); };
const key = async (...k) => { for (const x of k.slice(0, -1)) await p.keyboard.down(x); await p.keyboard.press(k.at(-1)); for (const x of k.slice(0, -1)) await p.keyboard.up(x); };
try {
  await p.goto('http://127.0.0.1:4700/'); await seen('Décrivez.'); await shot('accueil'); await click('Commencer'); await wait(500);
  await p.type('input[type=password]', 'mauvaise-cle'); await click('Tester la connexion'); await seen('Clé refusée par Arena'); await shot('cle-refusee');
  await p.$eval('input[type=password]', e => { e.select(); }); await p.type('input[type=password]', 'sk-banc-essai-123456'); await click('Tester la connexion'); await seen('Connexion réussie'); check(true, 'clé refusée puis acceptée'); await click('Continuer'); await seen('À votre image'); await shot('identite');
  await click('Cahier'); await p.type('.cols input', 'Camille'); await click('Ouvrir l’atelier'); await seen('que faut-il faire'); await shot('bureau');
  await ask('Crée un site pour mon école'); await seen('Une fois'); await shot('autorisation'); check(!!(await p.$('.stop:not(:disabled)')), 'bouton Arrêter actif');
  await auto(true);
  await seen('Travail vérifié'); await p.evaluate(() => { document.querySelector('[role=tab]') ?? document.querySelector('.top .icon:last-child').click(); }); await click('Aperçu', '[role=tab]'); await wait(900); await shot('site-ordinateur'); await click('Téléphone'); await shot('site-telephone');
  check(p.frames().some(f => /127\.0\.0\.1:\d+\/$/.test(f.url()) && f !== p.mainFrame()), 'aperçu affiché'); await click('Plan', '[role=tab]'); await shot('plan');
  await click('Fichiers', '[role=tab]'); await click('index.html', '.tree button'); await seen('<!doctype html>'); await p.click('.cm-content'); await key('Control', 'Home'); await p.keyboard.type('<!-- essai -->'); await key('Control', 's'); await seen('Fichier enregistré'); await shot('fichiers'); check(true, 'édition et enregistrement');
  await click('Historique', '[role=tab]'); await seen('créé'); await p.click('.changes li button'); await shot('historique'); await click('Tout annuler'); await click('Confirmer l’annulation'); await seen('À revoir', 8000); check(true, 'annulation refusée sur un fichier modifié depuis');
  await click('Terminal', '[role=tab]'); await wait(900); await p.keyboard.type('echo bonjour-$((40+2))'); await p.keyboard.press('Enter'); await seen('bonjour-42', 8000); await shot('terminal'); check(true, 'terminal réel');
  await key('Control', 'n'); await ask('Prépare un examen MYP avec son corrigé'); 
  await p.waitForSelector('.thread .doc', { timeout: 60000 }); await seen('Travail vérifié'); await p.click('.thread .doc'); await wait(1500); await shot('document'); check((await p.$eval('.report', e => e.innerText)).includes('7 calculs vérifiés sur 7'), 'rapport du document');
  await click('Corrigé', '.seg button'); await click('Pages', '.seg button'); await wait(1800); await shot('pages'); check((await p.$$('.pdf canvas')).length > 2, 'pages PDF dessinées'); await click('Relire', '.seg button'); await wait(1200);
  const f = await (await p.waitForSelector('.docview iframe')).contentFrame(); await f.evaluate(() => document.querySelector('[data-sel]').click()); await wait(300); await p.type('.revise textarea', 'Ajoute une consigne'); await shot('reprendre'); await click('Reprendre', '.revise .btn'); await seen('Version 2', 60000); await wait(1200); await click('Comparer', '.seg button'); await seen('modifiée'); await shot('comparaison'); check(true, 'reprise ciblée et comparaison');
  await click('Supprimer la discussion').catch(() => {}); await p.mouse.click(700, 400); await click('Réglages'); await wait(300); await shot('modeles'); for (const t of ['Connecteurs', 'Apparence', 'Budget', 'Autorisations', 'Voix', 'Données']) { await click(t, '.settings nav button'); await shot('reglages-' + t.toLowerCase().normalize('NFD').replace(/[^a-z]/g, '')); }
  for (const t of ['Nuit', 'Ardoise', 'Sous-bois', 'Grenat']) { await click('Apparence', '.settings nav button'); await click(t, '.themes button'); await wait(200); await p.keyboard.press('Escape'); await wait(300); await shot('theme-' + t.toLowerCase()); await click('Réglages'); }
  await p.keyboard.press('Escape'); await wait(200); await key('Control', 'k'); await p.type('.q', 'site'); await shot('palette'); await p.keyboard.press('Enter'); await wait(500); await click('Changer de modèle').catch(() => p.click('.model')); await shot('choix-modele'); await p.keyboard.press('Escape');
  const upd = d => p.evaluate(d => fetch('/api', { method: 'POST', body: JSON.stringify({ name: 'banc.update', args: [d] }) }), d); await upd({ status: 'ready', version: '9.9.9' }); await seen('Redémarrer pour mettre à jour'); await shot('mise-a-jour'); check(!(await p.$eval('.upd .btn.main', e => e.disabled)), 'mise à jour proposée');
  await auto(false); await key('Control', 'n'); await ask('Travaille longtemps'); await seen('sleep 30'); await p.evaluate(() => document.querySelector('.ask .btn.main')?.click()); await wait(600); check(await p.$eval('.upd .btn.main', e => e.disabled), 'pas de redémarrage pendant une tâche'); await click('Arrêter', '.stop'); await seen('Tâche arrêtée', 8000); check(true, 'arrêt immédiat'); await p.setViewport({ width: 960, height: 640 }); await shot('petite-fenetre'); await click('Plus tard'); await wait(300); check(!(await p.$('.upd')), 'mise à jour remise à plus tard');
  check(!(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth)), 'pas de débordement à 960 px');
} catch (e) { errors.push(e.message); await shot('echec'); }
const real = errors.filter(e => !/Failed to load resource/.test(e)); console.log(`${ok} contrôles réussis.`, real.length ? '\nERREURS :\n' + [...new Set(real)].join('\n') : 'Aucune erreur.'); await b.close(); srv.kill('SIGTERM'); process.exit(real.length ? 1 : 0);
