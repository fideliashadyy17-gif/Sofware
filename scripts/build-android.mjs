// Prépare la partie web et le noyau de l'application Android : android/app/src/main/assets, puis les moteurs natifs (--natif).
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
const root = path.resolve(import.meta.dirname, '..'), out = path.join(root, 'out/android'), app = path.join(root, 'android/app'), assets = path.join(app, 'src/main/assets'); process.chdir(root);
process.env.PHONE_UI = '1'; mkdirSync(out, { recursive: true });
execFileSync(process.execPath, ['scripts/assets.mjs'], { stdio: 'inherit' });
await (await import('vite')).build({ configFile: 'vite.config.mjs' });

// Le moteur Node d'Android n'a pas les données de langue : « \p{L} » y est une erreur de lecture. On écrit donc les caractères eux-mêmes.
const cache = {}, ranges = p => { if (cache[p]) return cache[p]; const re = new RegExp(`\\p{${p}}`, 'u'), l = []; let a = -1; for (let c = 0; c <= 0x110000; c++) { const on = c < 0x110000 && !(c >= 0xd800 && c < 0xe000) && re.test(String.fromCodePoint(c)); if (on && a < 0) a = c; if (!on && a >= 0) { l.push([a, c - 1]); a = -1; } } return (cache[p] = l); };
export const expand = src => src.split('\n').map(line => !/\\p\{/.test(line) ? line : line.replace(/(\\+)p\{([\w=]+)\}/g, (_, all, p, at) => { const b = all.length % 2 ? '\\' : '\\\\', keep = all.slice(b.length); let depth = false; for (let i = 0; i < at; i++) { if (line[i] === '\\') { i++; continue; } if (line[i] === '[') depth = true; else if (line[i] === ']') depth = false; } const t = ranges(p).map(([x, y]) => `${b}u{${x.toString(16)}}` + (x === y ? '' : `-${b}u{${y.toString(16)}}`)).join(''); return keep + (depth ? t : `[${t}]`); })).join('\n');
const unicode = { name: 'unicode', setup(b) { b.onLoad({ filter: /node_modules.*\.[cm]?js$/ }, a => { const s = readFileSync(a.path, 'utf8'); return s.includes('\\p{') ? { contents: expand(s), loader: 'js' } : undefined; }); } };
const nfd = []; for (let c = 0xc0; c < 0x1f00; c++) { const x = String.fromCharCode(c), y = x.normalize('NFD'); if (y !== x && y.normalize('NFC') === x) nfd.push([x, y]); }
await build({ bundle: true, platform: 'node', target: 'node18', format: 'cjs', logLevel: 'warning', legalComments: 'none', minify: true, keepNames: true, charset: 'utf8', plugins: [unicode], define: { 'import.meta.url': '__url', __NFD__: JSON.stringify(JSON.stringify(nfd)) }, banner: { js: "const __url=require('node:url').pathToFileURL(__filename).href;" }, external: ['electron', '@lydell/node-pty', '@napi-rs/canvas'], entryPoints: ['src/android/main.ts'], outfile: path.join(out, 'noyau/main.cjs') });
if (/\\p\{/.test(readFileSync(path.join(out, 'noyau/main.cjs'), 'utf8'))) throw new Error('Il reste une expression « \\p{…} » que le moteur d’Android ne sait pas lire.');

const version = JSON.parse(readFileSync('package.json', 'utf8')).version;
rmSync(assets, { recursive: true, force: true }); mkdirSync(assets, { recursive: true });
cpSync(path.join(out, 'public'), path.join(assets, 'public'), { recursive: true }); cpSync(path.join(out, 'noyau'), path.join(assets, 'noyau'), { recursive: true });
writeFileSync(path.join(assets, 'capacitor.config.json'), JSON.stringify({ appId: 'studio.agent.mobile', appName: 'Agent MKDD', webDir: 'public', loggingBehavior: 'none', server: { androidScheme: 'https' }, plugins: { SystemBars: { insetsHandling: 'native', initialViewportFitValueHint: 'cover' } } }));
writeFileSync(path.join(assets, 'capacitor.plugins.json'), '[]'); console.log(`Interface et noyau Android ${version} prêts.`);

if (process.argv.includes('--natif')) {
  // Moteur Node pour Android (nodejs-mobile, licence MIT), vérifié par son empreinte npm.
  const SHA = 'Lba5nYNwEbw+K9WQnxcyY/9Beagw+NIVbyrCU6burCJZ1p1iKxSXTp5rctgvRxzQb4ARY0r9Uy1k7Dseb1FhVw==', node = path.join(app, 'libnode');
  if (!existsSync(path.join(node, 'bin'))) { const t = path.join(out, 'nm'); mkdirSync(t, { recursive: true }); execFileSync('npm', ['pack', 'nodejs-mobile-react-native@18.20.4', '--pack-destination', t], { stdio: 'ignore' }); const f = path.join(t, 'nodejs-mobile-react-native-18.20.4.tgz'); if (createHash('sha512').update(readFileSync(f)).digest('base64') !== SHA) throw new Error('Empreinte du moteur Node inattendue.'); execFileSync('tar', ['xzf', f, '-C', t, 'package/android/libnode']); cpSync(path.join(t, 'package/android/libnode'), node, { recursive: true }); }
  // Transcription hors ligne : le même whisper.cpp que sous Windows.
  const ndk = process.env.ANDROID_NDK_HOME; if (!ndk) throw new Error('ANDROID_NDK_HOME manque.');
  execFileSync(process.execPath, ['scripts/whisper.mjs', '--android'], { stdio: 'inherit' });
}
