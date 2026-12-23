// Essai de la voix de bout en bout, avec un micro simulé par un fichier son. Usage : node scripts/voice-check.mjs <dossier de captures>
// VOIX_FR, VOIX_EN : fichiers WAV. WHISPER_EXE et MODELE (id=chemin) : vrai moteur local. Sans eux, le faux service répond.
import { spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
process.env.AWS_LAMBDA_JS_RUNTIME ??= 'nodejs22.x';
const out = process.argv[2] ?? 'out/captures-voix'; mkdirSync(out, { recursive: true }); const tmp = mkdtempSync(path.join(os.tmpdir(), 'voix-'));
const chromium = (await import('@sparticuz/chromium')).default, pp = (await import('puppeteer-core')).default, wait = ms => new Promise(r => setTimeout(r, ms));
/** Son de remplacement : une « voix » synthétique, avec un silence au début et à la fin. */
const tone = f => { const R = 16000, n = R * 6, b = Buffer.alloc(44 + n * 2); b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(R, 24); b.writeUInt32LE(R * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40); for (let i = 0; i < n; i++) { const t = i / R, on = t > 1 && t < 4; b.writeInt16LE(on ? Math.round(9000 * Math.abs(Math.sin(t * 5)) * (Math.sin(t * 950) + 0.5 * Math.sin(t * 2300))) / 2 | 0 : 0, 44 + i * 2); } writeFileSync(f, b); return f; };
const len = f => { const b = readFileSync(f); return (b.length - 44) / b.readUInt32LE(28); };
const real = !!process.env.WHISPER_EXE, FR = process.env.VOIX_FR ?? tone(path.join(tmp, 'fr.wav')), EN = process.env.VOIX_EN ?? FR; let n = 0, ok = 0;
const check = (c, t) => { if (!c) throw new Error('ÉCHEC : ' + t); ok++; console.log('  ok', t); };
/** Lance l'application du banc avec un micro donné. */
async function session(mic, { base = mkdtempSync(path.join(tmp, 'b-')), args = [], deny = false } = {}) {
  if (process.env.MODELE) { const d = path.join(base, 'donnees/modeles-voix'), [id, f] = process.env.MODELE.split('='); mkdirSync(d, { recursive: true }); copyFileSync(f, path.join(d, `ggml-${id}-q5_1.bin`)); }
  const srv = spawn(process.execPath, ['out/harness/harness.cjs'], { stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, BANC: base } }); await new Promise(r => srv.stdout.once('data', r));
  process.once('exit', () => srv.kill('SIGKILL'));
  const b = await pp.launch({ args: [...chromium.args, '--no-sandbox', ...(deny ? [] : ['--use-fake-ui-for-media-stream']), ...(mic ? ['--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${mic}%noloop`] : []), '--autoplay-policy=no-user-gesture-required', ...args], executablePath: await chromium.executablePath(), headless: 'shell' }), p = await b.newPage(), errors = [];
  p.on('pageerror', e => errors.push(e.message)); p.on('console', m => m.type() === 'error' && errors.push(m.text())); p.on('dialog', d => d.accept()); await p.setViewport({ width: 1440, height: 900 }); await p.goto('http://127.0.0.1:4700/', { waitUntil: 'domcontentloaded' });
  const api = (name, ...a) => p.evaluate((name, args) => fetch('/api', { method: 'POST', body: JSON.stringify({ name, args }) }).then(r => r.json()), name, a);
  const seen = (t, ms = 30000) => p.waitForFunction(t => document.body.innerText.includes(t), { timeout: ms }, t).catch(async () => { await p.screenshot({ path: path.join(out, 'echec.png') }); throw new Error('Texte attendu : ' + t); });
  const click = async (t, sel = 'button') => { const h = await p.waitForFunction((t, sel) => [...document.querySelectorAll(sel)].filter(e => e.offsetParent && !e.disabled && (e.textContent.trim() === t || e.getAttribute('aria-label') === t || e.textContent.trim().startsWith(t))).at(-1), { timeout: 15000 }, t, sel).catch(async () => { await p.screenshot({ path: path.join(out, 'echec.png') }); throw new Error('Introuvable : ' + t); }); await h.click(); };
  const shot = async (name, w = 400) => { await wait(w); await p.screenshot({ path: path.join(out, `${String(++n).padStart(2, '0')}-${name}.png`) }); };
  if (await p.waitForSelector('.hello input', { timeout: 6000 }).catch(() => null)) { await p.type('.hello input', 'Camille'); await click('Commencer'); await p.waitForSelector('[aria-label="Clé API"]'); await p.type('[aria-label="Clé API"]', 'sk-banc-essai-123456'); await click('Arena', '.which button'); await click('Ajouter', '.addkey .btn'); await seen('À votre image'); await click('Ouvrir l’atelier'); }
  await seen('que faut-il faire');
  return { p, b, api, seen, click, shot, errors, base, draft: () => p.$eval('#composer', e => e.value), close: async () => { await b.close(); srv.kill('SIGKILL'); await wait(300); } };
}
const setVoice = async (s, x) => { const v = (await s.api('app.state')).v?.settings?.voice ?? {}; await s.api('settings.set', { voice: { ...v, ...x } }); await s.p.reload({ waitUntil: 'domcontentloaded' }); await s.seen('que faut-il faire'); };
export { check, FR, EN, out, real, session, setVoice, tone, tmp, wait };
const done = t => { console.log(`${ok} contrôles réussis (${t})`); };
if (process.argv[1].endsWith('voice-check.mjs')) {
  let s;
  try {
    // 1. Première dictée : rien n'est installé ni choisi.
    s = await session(FR); const st = (await s.api('speech.state')).v; console.log('état', JSON.stringify(st));
    if (!process.env.MODELE) { await s.click('Dicter (Ctrl+Maj+D)'); await s.seen('Comment transcrire votre voix'); await s.shot('choix-transcription'); check(!(await s.p.$('.dict')), 'aucune dictée sans moteur : le choix est proposé'); await s.p.keyboard.press('Escape');
      const prov = (await s.api('app.state')).v.providers.find(p => p.id === 'arena'); await setVoice(s, { engine: 'api', providerId: prov.id, model: 'whisper-1', chosen: true }); }
    else await setVoice(s, { engine: 'local', localModel: process.env.MODELE.split('=')[0], chosen: true });
    // 2. Dictée : le niveau bouge, l'arrêt en pleine phrase ne perd rien.
    await s.click('Dicter (Ctrl+Maj+D)'); await s.p.waitForSelector('.dict .dotrec.on'); await s.p.waitForFunction(() => { const c = document.querySelector('.dict canvas'), d = c.getContext('2d').getImageData(0, 0, c.width, 3).data; return d.some((v, i) => i % 4 === 3 && v > 100); }, { timeout: 12000 }).catch(() => {}); await s.shot('dictee', 1200);
    check(!(await s.p.$('.dict-t b')), 'le micro reçoit du son, niveau affiché'); /* arrêt juste après la phrase : c'était la panne de la 1.1.0 */ await wait(process.env.VOIX_FR ? Math.max(0, len(FR) * 1000 - 1500) : 200); await s.click('Terminer'); await s.p.waitForFunction(() => document.querySelector('#composer').value.length > 8, { timeout: 90000 }).catch(() => { throw new Error('ÉCHEC : texte dicté absent'); }); await s.p.waitForFunction(() => !document.querySelector('.dict'), { timeout: 60000 });
    const t = await s.draft(); console.log('compris (fr) :', t); check(t.length > 8, 'la phrase dictée arrive dans la zone de saisie'); if (process.env.ATTENDU_FR) check(process.env.ATTENDU_FR.split(',').every(m => t.toLowerCase().includes(m)), `français compris : ${t}`); await s.p.type('#composer', ' Corrigé séparé.'); check((await s.draft()).endsWith('Corrigé séparé.'), 'le texte dicté se modifie avant l’envoi'); await s.shot('dictee-texte');
    await s.p.evaluate(() => { const e = document.querySelector('#composer'); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(e, ''); e.dispatchEvent(new Event('input', { bubbles: true })); });
    // 3. Enregistrement : pause, reprise, réécoute, transcription.
    await s.click('Joindre'); await s.shot('menu-joindre'); await s.click('Enregistrer un audio'); await s.p.waitForSelector('.recorder .big.on'); await wait(1600); await s.shot('enregistrement'); await s.click('Pause'); await wait(300); const t1 = await s.p.$eval('.recorder time', e => e.innerText); await wait(1500); const t2 = await s.p.$eval('.recorder time', e => e.innerText); check(t1 === t2, `la pause arrête l’enregistrement (${t1})`); await s.click('Reprendre'); await wait(2600); await s.click('Terminer', '.recorder .btn'); await s.p.waitForSelector('.player');
    check((await s.p.$eval('.player audio', a => new Promise(r => { a.onloadedmetadata = () => r(a.duration); if (a.readyState) r(a.duration); a.onerror = () => r(-1); }))) > 2, 'l’enregistrement se réécoute'); await s.click('Réécouter'); await wait(700); check(await s.p.$eval('.player audio', a => a.currentTime > 0.2 && !a.error), 'lecture en cours'); await s.shot('reecoute'); await s.seen('ne comprend pas l’audio directement'); check(true, 'modèle sans audio : expliqué, solution proposée');
    await s.click('Transcrire'); await s.p.waitForFunction(() => [...document.querySelectorAll('button')].some(e => e.innerText.trim() === 'Résumer'), { timeout: 90000 }); await s.shot('transcription'); await s.click('Joindre à ma demande'); await s.p.waitForSelector('.att .see'); check(true, 'transcription jointe'); await s.shot('transcription-jointe');
    // 4. Import d'un audio, puis résumé.
    const inp = await s.p.$('.bar input[type=file]'); await inp.uploadFile(EN); await s.p.waitForSelector('.player'); if (process.env.VOIX_EN) await s.click('Anglais'); await s.click('Transcrire'); await s.p.waitForFunction(() => [...document.querySelectorAll('button')].some(e => e.innerText.trim() === 'Résumer'), { timeout: 90000 }); const imp = await s.p.$eval('dialog textarea', e => e.value); console.log('compris (import) :', imp); if (process.env.ATTENDU_EN) check(process.env.ATTENDU_EN.split(',').every(m => imp.toLowerCase().includes(m)), `anglais compris : ${imp}`); await s.click('Résumer'); await s.p.waitForSelector('.me button.chip'); check(true, 'audio importé, transcrit et envoyé à résumer'); await s.shot('resume', 1500);
    // 5. Essai du micro dans les réglages.
    await s.click('Réglages'); await s.click('Voix', '.settings nav button'); await s.p.waitForSelector('.engine, .engines'); await s.shot('reglages-voix'); check(!s.errors.length, 'aucune erreur dans la page : ' + s.errors.join(' | ')); await s.close();
    // 6. Micro muet, absent, bloqué.
    const mute = path.join(tmp, 'muet.wav'), z = readFileSync(tone(mute)); z.fill(0, 44); writeFileSync(mute, z);
    s = await session(mute); await setVoice(s, { engine: 'api', providerId: 'arena', model: 'whisper-1', chosen: true }); await s.click('Dicter (Ctrl+Maj+D)'); await s.seen('Aucun son. Micro coupé ?', 9000); check(true, 'micro muet : signalé pendant la dictée'); await s.shot('micro-muet'); await s.click('Terminer'); await s.seen('Aucun son reçu.'); await s.seen('Essayer mon micro'); await s.close();
    s = await session(null); await setVoice(s, { engine: 'api', providerId: 'arena', model: 'whisper-1', chosen: true }); await s.click('Dicter (Ctrl+Maj+D)'); await s.seen('Aucun micro détecté.'); check(true, 'micro absent : expliqué'); await s.shot('micro-absent'); await s.close();
    s = await session(FR, { deny: true }); await s.p.evaluateOnNewDocument(() => { navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('Permission denied by system', 'NotAllowedError'); }; }); await setVoice(s, { engine: 'api', providerId: 'arena', model: 'whisper-1', chosen: true }); await s.click('Dicter (Ctrl+Maj+D)'); await s.seen('Windows bloque l’accès au micro.'); await s.seen('Ouvrir les paramètres Windows'); check(true, 'micro bloqué : expliqué, lien vers les paramètres'); await s.shot('micro-bloque'); await s.close();
    done(real ? 'vrai moteur local' : 'faux service'); process.exit(0);
  } catch (e) { console.log(e.stack); await s?.p.screenshot({ path: path.join(out, 'echec.png') }).catch(() => {}); console.log('ERREURS', s?.errors); process.exit(1); }
}
