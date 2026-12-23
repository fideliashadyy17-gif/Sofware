import { spawn } from 'node:child_process';
import { isWin, StudioError } from './util';

/** Reconnaissance vocale intégrée à Windows : gratuite, hors ligne. Elle lit un enregistrement, elle n'écoute plus le micro elle-même. */
const PS = (lang: string, wav: string) => `
$ErrorActionPreference='Stop'
[Console]::OutputEncoding=New-Object System.Text.UTF8Encoding($false)
function Say($t,$x){[Console]::Out.WriteLine((ConvertTo-Json -Compress @{type=$t;text=[string]$x}));[Console]::Out.Flush()}
try{
Add-Type -AssemblyName System.Speech
$all=[System.Speech.Recognition.SpeechRecognitionEngine]::InstalledRecognizers()
$r=$all|Where-Object{$_.Culture.Name -eq '${lang}'}|Select-Object -First 1
if(-not $r){$r=$all|Where-Object{$_.Culture.TwoLetterISOLanguageName -eq '${lang.slice(0, 2)}'}|Select-Object -First 1}
if(-not $r){Say 'error' 'nolang';exit 2}
$e=New-Object System.Speech.Recognition.SpeechRecognitionEngine($r)
$e.LoadGrammar((New-Object System.Speech.Recognition.DictationGrammar))
$e.SetInputToWaveFile('${wav.replace(/'/g, "''")}')
$n=0
$first=$true
while($n -lt 3){try{$x=$e.Recognize([TimeSpan]::FromSeconds(20))}catch{if($first){throw};break};$first=$false;if($x -and $x.Text){$n=0;Say 'final' $x.Text}else{$n++;if($e.AudioState -eq 'Stopped'){break}}}
}catch{Say 'error' $_.Exception.Message;exit 1}`;
const run = (script: string, signal?: AbortSignal) => new Promise<string>((res, rej) => {
  const p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'], signal });
  let out = ''; p.stdout!.setEncoding('utf8').on('data', d => { out += d; }); p.on('error', () => rej(signal?.aborted ? new StudioError('aborted', 'Transcription annulée.') : new StudioError('voice', 'La reconnaissance vocale de Windows n’a pas pu démarrer.'))); p.on('close', () => res(out));
});
export async function windowsTranscribe(wav: string, lang: string, signal?: AbortSignal): Promise<string> {
  if (!isWin) throw new StudioError('voice', 'Ce moteur fonctionne uniquement sous Windows.');
  const out = await run(PS(lang === 'en-US' ? 'en-US' : 'fr-FR', wav), signal), l = out.split(/\r?\n/).flatMap(x => { try { return x.trim() ? [JSON.parse(x)] : []; } catch { return []; } }), e = l.find(x => x.type === 'error');
  if (e) throw new StudioError(e.text === 'nolang' ? 'nolang' : 'voice', e.text === 'nolang' ? `Windows ne sait pas reconnaître ${lang === 'en-US' ? 'l’anglais' : 'le français'} sur cet ordinateur.` : `La reconnaissance vocale de Windows a échoué : ${e.text}`, 'Choisissez la transcription « Sur cet ordinateur » dans Réglages › Voix.');
  return l.filter(x => x.type === 'final').map(x => x.text).join(' ');
}
let langs: Promise<string[]> | undefined;
/** Langues que Windows sait reconnaître, par exemple « fr » et « en ». */
export const windowsLangs = () => (langs ??= isWin ? run('Add-Type -AssemblyName System.Speech;[System.Speech.Recognition.SpeechRecognitionEngine]::InstalledRecognizers()|ForEach-Object{$_.Culture.TwoLetterISOLanguageName}').then(o => [...new Set(o.split(/\s+/).filter(x => /^[a-z]{2}$/.test(x)))], () => []) : Promise.resolve([]));
