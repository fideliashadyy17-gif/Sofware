// Construit le moteur de transcription (whisper.cpp, licence MIT) pour Windows, dans out/voix. Usage : node scripts/whisper.mjs
// Deux versions : « rapide » (processeurs avec AVX2) et « compatible » (tous les processeurs 64 bits).
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
const COMMIT = '96ec4d9823e9d0211944172da35f9f29134af990', src = path.resolve('out/whisper-src'), out = path.resolve('out/voix'), win = process.platform === 'win32', exe = win ? 'whisper-cli.exe' : 'whisper-cli';
if (['rapide', 'compatible'].every(n => existsSync(path.join(out, n, exe)))) { console.log('Moteur vocal déjà construit.'); process.exit(0); }
const run = (c, a) => execFileSync(c, a, { stdio: ['ignore', 'ignore', 'inherit'] });
rmSync(src, { recursive: true, force: true }); mkdirSync(src, { recursive: true }); run('git', ['-C', src, 'init', '-q']); run('git', ['-C', src, 'fetch', '-q', '--depth', '1', 'https://github.com/ggml-org/whisper.cpp', COMMIT]); run('git', ['-C', src, '-c', 'advice.detachedHead=false', 'checkout', '-q', 'FETCH_HEAD']);
const head = execFileSync('git', ['-C', src, 'rev-parse', 'HEAD']).toString().trim(); if (head !== COMMIT) throw new Error('Source inattendue : ' + head);
for (const n of ['rapide', 'compatible']) {
  const on = n === 'rapide' ? 'ON' : 'OFF', b = path.join(src, 'b-' + n);
  // Tout est dans un seul fichier : aucune bibliothèque Microsoft à installer en plus.
  run('cmake', ['-S', src, '-B', b, '-DCMAKE_BUILD_TYPE=Release', '-DBUILD_SHARED_LIBS=OFF', '-DWHISPER_BUILD_TESTS=OFF', '-DWHISPER_BUILD_SERVER=OFF', '-DGGML_NATIVE=OFF', '-DGGML_OPENMP=OFF', ...['AVX', 'AVX2', 'FMA', 'F16C', 'BMI2'].map(x => `-DGGML_${x}=${on}`), `-DGGML_SSE42=${on}`, ...(win ? ['-A', 'x64', '-DCMAKE_POLICY_DEFAULT_CMP0091=NEW', '-DCMAKE_MSVC_RUNTIME_LIBRARY=MultiThreaded'] : [])]);
  run('cmake', ['--build', b, '--config', 'Release', '--target', 'whisper-cli', '-j', '4']);
  mkdirSync(path.join(out, n), { recursive: true }); copyFileSync([path.join(b, 'bin/Release', exe), path.join(b, 'bin', exe)].find(existsSync), path.join(out, n, exe));
}
copyFileSync(path.join(src, 'LICENSE'), path.join(out, 'LICENCE-whisper.txt')); console.log('Moteur vocal construit.');
