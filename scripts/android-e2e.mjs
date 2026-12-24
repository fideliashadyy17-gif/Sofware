// Essais de l'APK sur un émulateur Android. Usage : node scripts/android-e2e.mjs <ancien.apk> <nouveau.apk> <captures>
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import WebSocket from 'ws';
const [older, newer, dir] = process.argv.slice(2), APP = 'studio.agent.mobile', KEY = 'sk-essai-telephone-123456'; mkdirSync(dir, { recursive: true });
const wait = ms => new Promise(r => setTimeout(r, ms)), adb = (...a) => execFileSync('adb', a, { encoding: 'utf8', maxBuffer: 1e8, timeout: 240_000 }), sh = c => adb('shell', c), quiet = f => { try { return f(); } catch (e) { return String(e.stdout ?? '') + e.message; } };
let bad = 0; const log = [], check = (n, ok, d = '') => { const l = `${ok ? '✓' : '✗ ÉCHEC'} ${n}${d ? ` (${String(d).slice(0, 260)})` : ''}`; console.log(l); log.push(l); if (!ok) bad++; }, info = t => { console.log('· ' + t); log.push('· ' + t); };
const shot = n => { try { writeFileSync(`${dir}/android-${n}.png`, execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 1e8 })); } catch { /* capture facultative */ } };
const mock = spawn(process.execPath, ['out/harness/mock.cjs'], { env: { ...process.env, PORT: '4711' }, stdio: 'ignore' });

/** Pilote la WebView par son port de contrôle, ouvert seulement sur les appareils d'essai. */
class Page {
  static async open() {
    for (let i = 0; i < 120; i++) {
      try { const pid = sh(`pidof ${APP}`).trim().split(/\s+/)[0]; if (pid) { quiet(() => adb('forward', '--remove', 'tcp:9333')); adb('forward', 'tcp:9333', `localabstract:webview_devtools_remote_${pid}`); const l = await (await fetch('http://127.0.0.1:9333/json', { signal: AbortSignal.timeout(4000) })).json(), t = l.find(x => x.type === 'page' && x.url.startsWith('https://localhost')); if (t) { const p = new Page(); p.w = new WebSocket(t.webSocketDebuggerUrl, { maxPayload: 1e9 }); p.n = 0; p.q = new Map(); await new Promise((r, j) => { p.w.on('open', r); p.w.on('error', j); }); p.w.on('message', d => { const m = JSON.parse(d); p.q.get(m.id)?.(m); p.q.delete(m.id); }); return p; } } } catch { /* pas encore prête */ }
      await wait(1000);
    }
    throw new Error('La page de l’application ne s’ouvre pas.');
  }
  send(method, params = {}, ms = 400_000) { return new Promise((r, j) => { const id = ++this.n, t = setTimeout(() => j(new Error(`Pas de réponse : ${method}`)), ms); this.q.set(id, m => { clearTimeout(t); m.error ? j(new Error(m.error.message)) : r(m.result); }); this.w.send(JSON.stringify({ id, method, params })); }); }
  async eval(f, ...a) { const r = await this.send('Runtime.evaluate', { expression: `(${f})(${a.map(x => JSON.stringify(x)).join(',')})`, awaitPromise: true, returnByValue: true, userGesture: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text); return r.result.value; }
  /** Action du noyau, appelée depuis la page comme le fait l'interface. */
  call(name, ...args) { return this.eval(async (name, args) => { const l = await window.Capacitor.nativePromise('Studio', 'link', {}), r = await (await fetch(`http://127.0.0.1:${l.port}/api`, { method: 'POST', body: JSON.stringify({ t: l.token, name, args }) })).json(); if (r.e) throw new Error([r.e.message, r.e.hint].filter(Boolean).join(' ')); return r.v; }, name, args); }
  async until(f, s = 40, ...a) { for (let i = 0; i < s * 4; i++) { if (await this.eval(f, ...a).catch(() => false)) return true; await wait(250); } return false; }
  has = (t, s) => this.until(t => document.body.innerText.includes(t), s, t);
  /** Vrai toucher, à l'endroit du bouton. */
  async tap(t) { const p = await this.eval(t => { const l = [...document.querySelectorAll('button,[role=tab]')].filter(e => e.offsetWidth && !e.disabled), top = [...document.querySelectorAll('dialog[open]')].at(-1), k = top ? l.filter(e => top.contains(e)) : l, e = k.find(e => e.getAttribute('aria-label') === t) ?? k.find(e => e.textContent.trim() === t) ?? k.find(e => e.textContent.includes(t)); if (!e) return null; e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }, t); if (!p) throw new Error(`Bouton introuvable : ${t}`); await this.touch(p); }
  async touch({ x, y }) { await this.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }); await this.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await wait(500); }
  async type(sel, t) { await this.eval(s => { document.querySelector(s).focus(); }, sel); await this.send('Input.insertText', { text: t }); await wait(200); }
  async idle(s) { for (let i = 0; i < s; i++) { if (!(await this.call('app.state')).running.length) return true; await wait(1000); } return false; }
}
const start = () => sh(`am start -W -n ${APP}/.MainActivity`), top = () => /topResumedActivity[^\n]*|mResumedActivity[^\n]*/.exec(sh('dumpsys activity activities'))?.[0] ?? '';
/** Bouton d'un écran d'Android, trouvé par son texte. */
const native = async re => { for (let i = 0; i < 12; i++) { quiet(() => sh('uiautomator dump /sdcard/u.xml')); const x = quiet(() => sh('cat /sdcard/u.xml')), m = [...x.matchAll(/<node [^>]*>/g)].map(n => n[0]).find(n => re.test(n)), b = m && /bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(m); if (b) { sh(`input tap ${(+b[1] + +b[3]) / 2} ${(+b[2] + +b[4]) / 2}`); await wait(1200); return true; } await wait(1000); } return false; };
const wake = () => { sh('input keyevent KEYCODE_WAKEUP'); quiet(() => sh('wm dismiss-keyguard')); };

try {
  info(`Android ${sh('getprop ro.build.version.release').trim()}, API ${sh('getprop ro.build.version.sdk').trim()}, WebView ${/versionName=([\d.]+)/.exec(quiet(() => sh('dumpsys package com.google.android.webview')))?.[1] ?? '?'}, ${sh('getprop ro.product.cpu.abi').trim()}`);
  wake(); quiet(() => adb('uninstall', APP)); check('Installation', /Success/.test(adb('install', older))); adb('reverse', 'tcp:4711', 'tcp:4711'); adb('logcat', '-c');
  // Les alertes de l'émulateur sur ses propres applications (« Pixel Launcher ne répond pas ») cachent l'écran et prennent la touche Retour.
  quiet(() => sh('settings put global hide_error_dialogs 1')); quiet(() => sh('am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS'));
  const t0 = Date.now(); start(); let p = await Page.open(); check('Premier démarrage : l’accueil s’affiche', await p.has('Comment vous appelez-vous', 90), `${Math.round((Date.now() - t0) / 1000)} s`); await wait(1000); shot('1-accueil');
  // Sur l'écran d'un vrai téléphone, le haut et le bas ne doivent pas passer sous les barres d'Android.
  await p.type('.hello input', 'Essai'); await p.tap('Commencer'); await p.has('Importer depuis mon ordinateur'); await wait(1500); shot('2-cle');
  const r = await p.call('provider.addKey', { key: KEY, baseUrl: 'http://127.0.0.1:4711/v1', name: 'Essai' }); check('Ajout d’une API', r.count > 0); await p.call('settings.set', { userName: 'Essai', onboarded: true, model: { providerId: r.id, model: r.model } });
  for (const x of ['CAMERA', 'RECORD_AUDIO', 'POST_NOTIFICATIONS']) quiet(() => sh(`pm grant ${APP} android.permission.${x}`));
  await p.eval(() => { setTimeout(() => location.reload(), 50); }); await wait(2500); p = await Page.open(); check('Atelier', await p.until(() => !!document.querySelector('#composer'), 60)); await wait(3000); shot('3-atelier');
  const under = await p.eval(() => { const t = document.querySelector('.top').getBoundingClientRect(), b = document.body.getBoundingClientRect(), s = getComputedStyle(document.body); return { top: t.top, pad: s.paddingTop, bottom: s.paddingBottom, h: innerHeight, w: innerWidth }; }); info(`Marges : ${JSON.stringify(under)}`);

  // Une vraie discussion, par l'écran : accord demandé, Pause, Continuer.
  await p.type('#composer', 'Crée un site vitrine'); await p.tap('Envoyer'); check('Pause visible', await p.until(() => /Pause/.test(document.querySelector('.hold')?.textContent ?? ''), 20)); await p.tap('Pause'); check('Continuer visible', await p.until(() => /Continuer/.test(document.querySelector('.hold')?.textContent ?? ''), 20)); shot('4-pause'); const h = await p.eval(() => { const r = document.querySelector('.hold').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }); await p.touch(h);
  for (let i = 0; i < 80; i++) { if (await p.eval(() => !!document.querySelector('.ask .btn.main'))) await p.tap('Une fois').catch(() => {}); if (i > 4 && !(await p.call('app.state')).running.length) break; await wait(700); }
  check('Site créé et contrôlé', await p.has('Travail vérifié', 30)); shot('5-site'); const st = await p.call('app.state'), pj = st.projects[0].id, one = st.sessions[0].id, look = JSON.stringify((await p.call('session.get', one)).items); check('Contrôle de l’aperçu par Android', /Titre : École Les Palmiers/.test(look), /Titre :[^"]{0,160}/.exec(look)?.[0]);
  await p.tap('Espace de travail'); await p.tap('Aperçu'); check('Aperçu affiché', await p.until(() => !!document.querySelector('.device iframe'), 20)); await wait(2500); shot('6-apercu'); sh('input keyevent KEYCODE_BACK'); await wait(700); check('Retour ferme le panneau', await p.eval(() => !document.querySelector('.split'))); check('L’application reste ouverte', top().includes(APP));

  // Examen, pendant que l'utilisateur est sur l'écran d'accueil du téléphone, puis écran éteint.
  await p.call('access.set', 'full', undefined, true); const s2 = await p.call('session.create', pj); await p.call('agent.send', s2.id, 'Crée un examen MYP sur Pythagore'); sh('input keyevent KEYCODE_HOME'); await wait(800); sh('input keyevent KEYCODE_SLEEP'); const busy = quiet(() => sh(`dumpsys activity services ${APP}`)); check('Travail en arrière-plan autorisé par Android', /WorkService/.test(busy) && /isForeground=true/.test(busy));
  let done = ''; for (let i = 0; i < 90 && !/a terminé|terminé/i.test(done); i++) { await wait(2000); done = quiet(() => sh('dumpsys notification --noredact')).split('NotificationRecord').filter(x => x.includes(APP)).join('\n'); } check('Notification de fin, application en arrière-plan', /terminé/i.test(done), /android\.title=[^\n]*/.exec(done)?.[0]);
  wake(); start(); await wait(1500); p = await Page.open(); check('Tâche terminée', await p.idle(60)); check('Service arrêté après la tâche', !/isForeground=true/.test(quiet(() => sh(`dumpsys activity services ${APP}`))));
  const docs = await p.call('docs.list', pj), v = docs[0]?.versions.at(-1); check('Examen : sujet et corrigé, en PDF et Word', v?.files.length === 4 && v.report.pages > 1, JSON.stringify(v?.report ?? {})); check('Calculs vérifiés', v?.report.ok && v.report.checked === v.report.passed);
  const pdf = await p.call('docs.pdf', docs[0].id, v.n, false), txt = await p.call('attachment.read', 'x.pdf', pdf); writeFileSync(`${dir}/examen.pdf`, Buffer.from(pdf, 'base64')); check('PDF d’Android lisible', /Page 1/.test(txt.data) && txt.data.length > 900, `${Math.round(pdf.length * 0.75 / 1024)} Ko, ${txt.data.length} caractères`);
  await p.eval(() => { setTimeout(() => location.reload(), 50); }); await wait(2500); p = await Page.open(); await p.until(() => !!document.querySelector('#composer'), 60);
  // L'ouverture ne doit jamais rester bloquée, même rechargée douze fois de suite.
  let opened = 0; for (let i = 0; i < 12; i++) { await p.eval(() => { window.__old = 1; setTimeout(() => location.reload(), 30); }); if (await p.until(() => !window.__old && !!document.querySelector('#composer'), 15)) opened++; } check('Ouverture jamais bloquée', opened === 12, `${opened} sur 12`);
  await wait(1500); await p.tap('Discussions'); await p.tap('Bibliothèque'); await wait(1200); check('Bibliothèque', await p.until(() => document.querySelectorAll('.lib li b').length > 1 && !document.querySelector('.lib .spin'), 30), await p.eval(() => [...document.querySelectorAll('.lib li b')].slice(0, 6).map(e => e.textContent).join(', '))); await wait(600); shot('7-bibliotheque'); await p.eval(() => window.retour()); await wait(400);
  await p.tap('Espace de travail'); await p.tap('Documents'); await wait(600); await p.eval(() => { document.querySelector('.doclist .doc')?.click(); }); await wait(4000); shot('8-document');

  // Fichiers, par les vrais écrans d'Android.
  const zip = p.call('data.export').catch(e => 'erreur : ' + e.message); check('Écran « Enregistrer » d’Android', await native(/(text|content-desc)="(SAVE|Save|ENREGISTRER|Enregistrer)"/)); shot('9-enregistrer'); const out = await Promise.race([zip, wait(30_000).then(() => 'délai')]); const kept = quiet(() => sh('ls -l /sdcard/Download')); check('Sauvegarde ZIP écrite dans Téléchargements', /\.zip/.test(kept), `${out} ${kept.split('\n').filter(l => /zip/.test(l)).join()}`);
  p = await Page.open();

  // Micro, caméra et transcription hors ligne avec le vrai modèle.
  const mic = await p.eval(async () => { const s = await navigator.mediaDevices.getUserMedia({ audio: true }), n = s.getAudioTracks().length; s.getTracks().forEach(t => t.stop()); return n; }).catch(e => e.message); check('Micro', mic === 1, mic);
  const cam = await p.eval(async () => { const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } }), v = document.createElement('video'); v.muted = true; v.srcObject = s; await v.play(); const r = `${v.videoWidth} × ${v.videoHeight}`; s.getTracks().forEach(t => t.stop()); return r; }).catch(e => 'erreur ' + e.message); check('Caméra', /^[1-9]\d+ × /.test(cam), cam);
  if (process.env.VOIX) {
    await p.call('speech.install', 'base').catch(e => info('Modèle : ' + e.message)); for (let i = 0; i < 180; i++) { if ((await p.call('speech.state')).models.some(m => m.id === 'base' && m.installed)) break; await wait(1000); }
    await p.call('settings.set', { voice: { engine: 'local', chosen: true, localModel: 'base' } }); const t = Date.now(), said = await p.call('speech.transcribe', readFileSync(process.env.VOIX).toString('base64'), 'fr-FR').catch(e => 'erreur ' + e.message); check('Transcription hors ligne', /math/i.test(said) && /fonctions/i.test(said), `${((Date.now() - t) / 1000).toFixed(1)} s : ${said}`);
  }
  const up = await p.call('update.check'); check('Recherche de mise à jour', ['none', 'ready'].includes(up.status), JSON.stringify(up));

  // Les clés, sur le disque : illisibles, et la clé de chiffrement est elle-même chiffrée par le coffre d'Android.
  quiet(() => adb('root')); await wait(2500); adb('wait-for-device'); const F = `/data/data/${APP}/files`, sec = quiet(() => sh(`cat ${F}/donnees/secrets.json`)); check('Clé API chiffrée sur le téléphone', sec.length > 20 && !sec.includes(KEY) && !Buffer.from(sec, 'base64').toString('latin1').includes(KEY)); const all = quiet(() => sh(`grep -rl ${KEY} /data/data/${APP} || echo rien`)); check('Clé absente de tous les fichiers', all.trim() === 'rien', all); check('Clé du coffre protégée', Number(quiet(() => sh(`stat -c %s ${F}/cle.bin`))) === 60); adb('reverse', 'tcp:4711', 'tcp:4711');

  // Fermeture brutale, puis mise à jour par-dessus : rien ne doit manquer.
  p = await Page.open(); const snap = async () => { const a = await p.call('app.state'); return JSON.stringify({ s: a.settings, p: a.providers.map(x => [x.id, x.name, x.hasKey]), pj: a.projects.map(x => [x.id, x.name]), l: a.sessions.map(x => [x.id, x.title]), d: (await p.call('docs.list', pj)).map(x => [x.id, x.versions.length]), i: (await p.call('session.get', one)).items.length }); }; const before = await snap(), was = (await p.call('app.state')).version;
  sh(`am force-stop ${APP}`); start(); p = await Page.open(); check('Relance : tout est là', (await snap()) === before);
  check('Mise à jour installée par-dessus', /Success/.test(adb('install', '-r', newer))); start(); p = await Page.open(); await p.until(() => !!document.querySelector('#composer'), 60); const now = (await p.call('app.state')).version; check('Nouvelle version', now !== was, `${was} → ${now}`); check('Mise à jour sans aucune perte', (await snap()) === before); check('La clé fonctionne encore', (await p.call('provider.connect', r.id)).count > 0); check('Accueil non redemandé', !(await p.eval(() => document.body.innerText.includes('Comment vous appelez-vous')))); await wait(3500); shot('10-apres-mise-a-jour');
  await p.call('settings.set', { theme: 'nuit' }); await p.eval(() => { setTimeout(() => location.reload(), 50); }); await wait(4500); p = await Page.open(); await p.until(() => !!document.querySelector('#composer'), 60); await wait(3000); shot('11-nuit');
  const crash = quiet(() => adb('logcat', '-d', '-b', 'crash')); check('Aucun arrêt brutal', !crash.includes(APP), crash.slice(0, 600));
  // Même application, moteur ARM des vrais téléphones, si cet émulateur sait le traduire. Pour information seulement.
  if (/arm64/.test(sh('getprop ro.product.cpu.abilist'))) { try { quiet(() => adb('uninstall', APP)); adb('install', '--abi', 'arm64-v8a', newer); start(); const q = await Page.open(); info(`Moteur ARM 64 bits (traduit) : ${(await q.has('Comment vous appelez-vous', 120)) ? 'démarre' : 'ne répond pas'}`); } catch (e) { info(`Moteur ARM 64 bits (traduit) : non essayé, ${e.message.slice(0, 120)}`); } } else info('Moteur ARM 64 bits : cet émulateur ne sait pas l’essayer.');
} catch (e) { shot('erreur'); check('Parcours', false, e.stack); }
if (bad) writeFileSync(`${dir}/journal.txt`, quiet(() => adb('logcat', '-d')).split('\n').filter(l => /AgentMKDD|AndroidRuntime|DEBUG|chromium|Capacitor|studio\.agent/.test(l)).slice(-400).join('\n'));
writeFileSync(`${dir}/resultat.txt`, log.join('\n')); mock.kill(); process.exit(bad ? 1 : 0);
