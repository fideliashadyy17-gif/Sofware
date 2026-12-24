// Mini-fenêtre sous un vrai Windows, à 100 %, 125 % et 150 %, avec une vraie souris.
//   node scripts/mini-dpi.mjs <programme> <nom du processus> [constat]     « constat » : mesure sans juger (ancienne version)
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
const [exe, name, mode] = process.argv.slice(2), see = mode === 'constat', out = 'captures'; mkdirSync(out, { recursive: true });
const wait = ms => new Promise(r => setTimeout(r, ms)), note = [], say = t => { console.log(t); note.push(t); }, bad = [], ok = (c, t) => { say(`${c ? 'ok' : 'ÉCHEC'} ${t}`); if (!c) bad.push(t); };
const until = async (f, ms, what) => { const e = Date.now() + ms; for (;;) { const r = await Promise.resolve().then(f).catch(() => 0); if (r) return r; if (Date.now() > e) throw new Error(`Attendu : ${what}`); await wait(300); } };
const tool = path.resolve('out/fenetre.exe'); mkdirSync('out', { recursive: true }); if (!existsSync(tool)) execFileSync('C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe', ['/nologo', '/r:System.Drawing.dll', `/out:${tool}`, path.resolve('scripts/fenetre.cs')], { stdio: 'inherit' });
const run = (...a) => { try { return execFileSync(tool, a.map(String), { encoding: 'utf8' }).trim(); } catch (e) { return `${e.stdout ?? ''}`.trim() + ` (code ${e.status})`; } };
const track = async (n = 1, ms = 150) => run('suivre', name, n, ms).split(/\r?\n/).map(l => (l.trim() === '-' ? null : l.trim().split(' ').map(Number))), rect = async () => (await track())[0], same = (a, b, d = 0) => !!a && !!b && a.slice(0, 4).every((v, i) => Math.abs(v - b[i]) <= d);
const kill = () => { try { execFileSync('taskkill', ['/IM', name + '.exe', '/F', '/T'], { stdio: 'ignore' }); } catch { /* déjà fermée */ } };
const file = path.join(process.env.APPDATA, 'Agent Studio', 'mini.json'), mock = spawn(process.execPath, ['out/harness/mock.cjs'], { stdio: 'inherit' });
let b, p; const call = (n, ...a) => p.evaluate((n, a) => window.studio.call(n, a).then(r => { if (r.e) throw new Error(r.e.message); return r.v; }), n, a);
const open = async extra => { spawn(exe, [...(see || /Agent Studio/.test(exe) ? [] : ['.']), '--remote-debugging-port=9222', ...extra], { stdio: 'ignore', detached: true }).unref(); b = await until(() => puppeteer.connect({ browserURL: 'http://127.0.0.1:9222', defaultViewport: null }), 60_000, 'démarrage'); p = await until(async () => (await b.pages()).find(x => x.url() === 'app://studio/'), 20_000, 'fenêtre'); await until(() => p.evaluate(() => !!window.studio && document.body.innerText.length > 5), 20_000, 'interface'); };
const mini = async () => { await call('mini.show'); const m = await until(async () => (await b.pages()).find(x => x.url().includes('?mini')), 10_000, 'mini-fenêtre'); await m.waitForSelector('#composer', { timeout: 15_000 }); await wait(900); return m; };
const shut = async () => { await b.disconnect(); kill(); await wait(1200); };
try {
  run('plein'); say(`écran : ${run('ecran', 1920, 1080)}`);
  for (const pct of [100, 125, 150]) {
    kill(); await wait(800); rmSync(file, { force: true }); const r = run('echelle', pct); let extra = [], real = /resultat 0$/.test(r); await wait(2500); if (!real) extra = [`--force-device-scale-factor=${pct / 100}`];
    await open(extra); const s = await call('app.state'); if (!s.settings.onboarded) { const x = await call('provider.add', { name: 'Essai', kind: 'openai', baseUrl: 'http://127.0.0.1:4701/v1', key: 'sk-secret-essai-1234567890', model: 'modele-a' }); await call('settings.set', { onboarded: true, userName: 'Camille', model: { providerId: x.id, model: 'modele-a' } }); await p.reload(); await wait(1500); }
    let m = await mini(); const k = await m.evaluate(() => devicePixelRatio), zone = run('zone').split(' ').map(Number), first = await rect(), edge = Math.ceil(9 * k), inside = r => !!r && r[0] >= zone[0] - edge && r[1] >= zone[1] - 2 && r[0] + r[2] <= zone[0] + zone[2] + edge && r[1] + r[3] <= zone[1] + zone[3] + edge;
    say(`── ${pct} % (${real ? 'réglage de Windows' : 'échelle simulée : ' + r}), rapport ${k}, zone ${zone.join(' ')}, départ ${first}`); ok(Math.abs(k - pct / 100) < 0.01, `${pct} % : échelle appliquée`);
    // 1. Sans rien toucher, puis en écrivant, en recevant une réponse, en fermant et en rouvrant.
    const still = await track(20, 150); ok(still.every(x => same(x, first)), `${pct} % : immobile sans rien faire (${still.at(-1)})`);
    for (let i = 0; i < 6; i++) { await m.focus('#composer'); await m.keyboard.down('Shift'); await m.keyboard.press('Enter'); await m.keyboard.up('Shift'); await wait(120); } for (let i = 0; i < 6; i++) { await m.keyboard.press('Backspace'); await wait(120); }
    let now = await rect(); ok(!!now && now[0] === first[0] && now[1] === first[1] && Math.abs(now[2] - first[2]) <= 1, `${pct} % : le texte sur plusieurs lignes ne la déplace pas (${now})`);
    await m.type('#composer', 'Bonjour'); await m.keyboard.press('Enter'); const live = await track(25, 150); await wait(500); const big = await rect(); ok(live.every(x => x && x[0] === first[0] && x[1] === first[1] && inside(x)), `${pct} % : la réponse agrandit sans déplacer (${big})`);
    for (let i = 0; i < 12; i++) { await call('mini.hide'); await wait(120); await call('mini.show'); await wait(200); } now = await rect(); ok(same(now, big), `${pct} % : 12 fermetures et ouvertures, même place (${now})`);
    for (let i = 0; i < 6; i++) { await m.keyboard.down('Control'); await m.keyboard.press('n'); await m.keyboard.up('Control'); await wait(350); await m.type('#composer', 'Bonjour'); await m.keyboard.press('Enter'); await wait(1300); } now = await rect(); ok(same(now, big, 1) && inside(now), `${pct} % : 6 nouvelles demandes, même place (${now})`);
    ok(await m.evaluate(() => { scrollTo(0, 500); return scrollY === 0 && document.documentElement.scrollTop === 0; }), `${pct} % : la page ne défile pas dans la fenêtre`); await m.screenshot({ path: path.join(out, `mini-${see ? 'avant' : 'apres'}-${pct}.jpg`), type: 'jpeg', quality: 60 }).catch(() => {});
    if (see) { await shut(); continue; }
    // 2. Glissée à la souris par son en-tête, puis immobile, puis retrouvée après une fermeture et un redémarrage.
    const grab = async (dx, dy, again = 1) => { const x = await rect(); if (!x) return null; const g = [x[0] + Math.round(x[2] * 0.55), x[1] + Math.round(18 * k)], watch = spawn(tool, ['suivre', name, '30', '60']); let seen = ''; watch.stdout.on('data', d => { seen += d; }); let on = ''; await new Promise(r => { const c = spawn(tool, ['glisser', ...g, g[0] + dx, g[1] + dy].map(String)); c.stdout.on('data', d => { on += d; }); c.on('exit', r); }); await wait(1100); say(`   glissée ${dx},${dy} (${on.trim()}) : ${seen.trim().split(/\r?\n/).filter((l, i, a) => l !== a[i - 1])
    .slice(-6).join(' | ')}`); const y = await rect(); if (again && same(x, y)) { say('   pas de déplacement, second essai'); return grab(dx, dy, 0); } return y; };
    const a = await rect(), moved = await grab(-180, 60); ok(moved && Math.abs(moved[0] - a[0] + 180) <= 20 && Math.abs(moved[1] - a[1] - 60) <= 20 && inside(moved), `${pct} % : suit la souris (${a} → ${moved})`);
    const after = await track(15, 150); ok(after.every(x => same(x, moved)), `${pct} % : immobile une fois lâchée`); await call('mini.hide'); await wait(200); await call('mini.show'); await wait(500); now = await rect(); ok(same(now, moved, 1), `${pct} % : place gardée après fermeture (${now})`);
    // 3. Redimensionnée par le coin, sans que la suite de la conversation y touche.
    const z = await rect(); run('glisser', z[0] + z[2] - 2, z[1] + z[3] - 2, z[0] + z[2] - 2 + 110, z[1] + z[3] - 2 - 90); await wait(600); const sized = await rect(); ok(sized && Math.abs(sized[2] - z[2] - 110) <= 4 && Math.abs(sized[3] - z[3] + 90) <= 4 && Math.abs(sized[0] - z[0]) <= 1 && Math.abs(sized[1] - z[1]) <= 1, `${pct} % : se redimensionne (${z} → ${sized})`);
    await m.type('#composer', 'Bonjour encore'); await m.keyboard.press('Enter'); const keep = await track(15, 150); ok(keep.every(x => same(x, sized, 1)), `${pct} % : taille et place gardées pendant la réponse (${keep.at(-1)})`);
    // 4. Poussée hors de l'écran : elle revient entière.
    for (const [dx, dy, t] of [[300, -600, 'en haut'], [900, 640, 'en bas à droite'], [-300, -150, 'vers le milieu'], [-2600, 0, 'à gauche'], [600, -900, 'en haut à droite']]) { const prev = await rect(), x = await grab(dx, dy); if (!inside(x) || pct === 100) run('photo', path.resolve(out, `ecran-${pct}-${dx}.jpg`)); ok(inside(x) && !same(x, prev, 5), `${pct} % : poussée ${t}, elle reste entière (${x})`); }
    const last = await rect() ?? [0, 0, 0, 0]; await shut(); await open(extra); m = await mini(); now = await rect(); ok(now && Math.abs(now[0] - last[0]) <= 1 && inside(now) && Math.abs(now[2] - last[2]) <= 2, `${pct} % : place gardée après un redémarrage (${last} → ${now})`); await shut();
  }
  // 5. Changement d'échelle pendant qu'elle est ouverte.
  if (!see) { run('echelle', 100); await wait(2000); rmSync(file, { force: true }); await open([]); await mini(); if (/resultat 0$/.test(run('echelle', 150))) { await wait(3000); const zone = run('zone').split(' ').map(Number), x = await rect(); ok(x && x[4] === 144 && x[0] >= -14 && x[1] >= 0 && x[0] + x[2] <= zone[2] + 14 && x[1] + x[3] <= zone[3] + 14, `passage de 100 % à 150 % fenêtre ouverte : toujours entière (${x})`); } await shut(); }
} catch (e) { say(`ÉCHEC : ${e.message}`); bad.push(e.message); }
run('echelle', 100); mock.kill(); kill(); for (let i = 0; i < note.length; i += 12) console.log(`::notice title=mini ${see ? 'avant' : 'après'} ${i / 12 + 1}::${note.slice(i, i + 12).join('\n').replace(/%/g, '%25').replace(/\n/g, '%0A')}`);
process.exit(see ? 0 : bad.length ? 1 : 0);
