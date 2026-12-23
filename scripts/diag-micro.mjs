// Rejoue l'ancienne dictée (1.1.0, version publiée) avec une vraie capture Windows par micro virtuel.
import { execFileSync, spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { build } from 'esbuild';
const say = t => console.log(`::notice title=diagnostic::${String(t).replace(/%/g, '%25').replace(/\r?\n/g, '%0A')}`), wait = ms => new Promise(r => setTimeout(r, ms));
const ps = (s, ms = 120000) => { try { return execFileSync('powershell.exe', ['-NoProfile', '-Command', s], { encoding: 'utf8', timeout: ms }).trim(); } catch (e) { return 'ERREUR ' + (e.stderr || e.message).slice(0, 400); } };
execFileSync('git', ['fetch', '-q', '--depth', '1', 'origin', 'refs/tags/v1.1.0']); writeFileSync('src/core/voice-110.ts', execFileSync('git', ['show', 'FETCH_HEAD:src/core/voice.ts']));
await build({ entryPoints: ['src/core/voice-110.ts'], bundle: true, platform: 'node', format: 'esm', outfile: 'out/voice110.mjs', logLevel: 'error' });
const { Voice } = await import('../out/voice110.mjs');
say('reconnaissances installées : ' + ps("Add-Type -AssemblyName System.Speech;[System.Speech.Recognition.SpeechRecognitionEngine]::InstalledRecognizers()|%{$_.Culture.Name+' '+$_.Description}"));
say('voix : ' + ps("Add-Type -AssemblyName System.Speech;(New-Object System.Speech.Synthesis.SpeechSynthesizer).GetInstalledVoices()|%{$_.VoiceInfo.Culture.Name+' '+$_.VoiceInfo.Name}"));
const wav = (f, v, t) => ps(`Add-Type -AssemblyName System.Speech;$s=New-Object System.Speech.Synthesis.SpeechSynthesizer;try{$s.SelectVoiceByHints('NotSet','NotSet',0,'${v}')}catch{};$s.SetOutputToWaveFile('${process.cwd()}\\${f}');$s.Speak('${t}');$s.Dispose()`);
wav('en.wav', 'en-US', 'Please open the document'); 
const play = f => new Promise(r => spawn('powershell.exe', ['-NoProfile', '-Command', `(New-Object System.Media.SoundPlayer '${process.cwd()}\\${f}').PlaySync()`]).on('exit', r));
async function run(name, lang, before, after) {
  const ev = [], t0 = Date.now(), v = new Voice(e => ev.push([Date.now() - t0, e.type, e.text])); v.start(lang);
  if (before === 'ready') for (let i = 0; i < 300 && !ev.length; i++) await wait(100); else await wait(before);
  const s = Date.now() - t0; await play('en.wav'); const e = Date.now() - t0; await wait(after); v.stop(); await wait(1500);
  say(`${name}\nparole de ${s} à ${e} ms, arrêt ${after} ms après\névénements : ${JSON.stringify(ev)}`);
}
await run('A. on attend « prêt », puis 4 s de silence', 'en-US', 'ready', 4000);
await run('B. on attend « prêt », arrêt juste après la phrase', 'en-US', 'ready', 100);
await run('C. on parle dès le clic', 'en-US', 0, 4000);
await run('D. français', 'fr-FR', 'ready', 4000);
process.exit();
