import { expect, test } from 'vitest';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { run } from '../src/core/shell';
import { isWin } from '../src/core/util';
import { Voice } from '../src/core/voice';
import { tmp } from './util';
test.skipIf(!isWin)('Windows : commandes en UTF-8, avec guillemets', async () => {
  const d = await tmp(), r = await run('echo "été à l’école" && node -e "console.log(1+1)"', d, 20_000, new AbortController().signal); expect(r.code).toBe(0); expect(r.output).toMatch(/été à l’école/); expect(r.output).toMatch(/2/);
  const q = await run('node -e "console.log(process.argv[1])" "a & b !x! %OS%" && exit /b 3', d, 20_000, new AbortController().signal); expect(q.output).toMatch(/a & b !x! Windows_NT/); expect(q.code).toBe(3);
});
test.skipIf(!isWin)('Windows : arrêt de toute l’arborescence d’une commande', async () => {
  const ac = new AbortController(), t = Date.now(); setTimeout(() => ac.abort(), 1000); await expect(run('ping -n 30 127.0.0.1', await tmp(), 60_000, ac.signal)).rejects.toMatchObject({ code: 'aborted' }); expect(Date.now() - t).toBeLessThan(6000);
});
test.skipIf(!isWin)('Windows : la dictée reconnaît une phrase enregistrée (anglais)', async () => {
  const wav = path.join(await tmp(), 'voix.wav'); execFileSync('powershell.exe', ['-NoProfile', '-Command', `Add-Type -AssemblyName System.Speech;$s=New-Object System.Speech.Synthesis.SpeechSynthesizer;$s.SetOutputToWaveFile('${wav}');$s.Speak('Hello, please open the document');$s.Dispose()`]);
  const ev: any[] = []; await new Promise<void>(r => { const v = new Voice(e => { ev.push(e); if (e.type === 'end') r(); }); v.start('en-US', wav); }); expect(ev[0]).toMatchObject({ type: 'ready' }); expect(ev.filter(e => e.type === 'final').map(e => e.text).join(' ')).toMatch(/document/i);
}, 90_000);
