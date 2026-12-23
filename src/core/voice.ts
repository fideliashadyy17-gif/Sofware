import { spawn, type ChildProcess } from 'node:child_process';
import type { Events } from '../shared/types';
import { isWin, StudioError } from './util';

/** Reconnaissance vocale intégrée à Windows : gratuite, hors ligne, aucune donnée envoyée. */
export const PS = (lang: string, wav?: string) => `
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
${wav ? `$e.SetInputToWaveFile('${wav.replace(/'/g, "''")}')` : `try{$e.SetInputToDefaultAudioDevice()}catch{Say 'error' 'nomic';exit 3}`}
$e.EndSilenceTimeout=[TimeSpan]::FromMilliseconds(700)
Say 'ready' $r.Culture.Name
while($true){$x=$e.Recognize([TimeSpan]::FromSeconds(${wav ? 10 : 30}));if($x -and $x.Text){Say 'final' $x.Text}elseif(${wav ? '$true' : '$false'}){break}}
}catch{Say 'error' $_.Exception.Message;exit 1}`;

export class Voice {
  private p?: ChildProcess;
  constructor(private emit: (e: Events['voice']) => void) {}
  start(lang: string, wav?: string) {
    if (!isWin) throw new StudioError('voice', 'La dictée intégrée fonctionne uniquement sous Windows.', 'Choisissez « Transcription par API » dans les réglages.');
    this.stop();
    const p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(PS(lang === 'en-US' ? 'en-US' : 'fr-FR', wav), 'utf16le').toString('base64')], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    this.p = p; let buf = ''; p.stdout!.setEncoding('utf8');
    p.stdout!.on('data', (d: string) => { buf += d; for (let i; (i = buf.indexOf('\n')) >= 0;) { const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (l) try { const j = JSON.parse(l); this.emit(j.type === 'error' ? { type: 'error', text: ({ nolang: 'La reconnaissance vocale de cette langue n’est pas installée. Ouvrez Paramètres Windows › Heure et langue › Voix, puis ajoutez la langue.', nomic: 'Aucun microphone détecté, ou accès refusé par Windows.' } as any)[j.text] ?? j.text } : j); } catch { /* ligne étrangère */ } } });
    p.on('error', () => this.emit({ type: 'error', text: 'La reconnaissance vocale de Windows n’a pas pu démarrer.' }));
    p.on('exit', () => { if (this.p === p) this.p = undefined; this.emit({ type: 'end' }); });
  }
  stop() { const p = this.p; this.p = undefined; p?.kill(); }
}
