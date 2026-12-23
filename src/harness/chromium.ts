/** Banc d'essai : fournit au noyau les services d'Electron au moyen d'un Chromium sans fenêtre. */
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { Host } from '../core/host';
import { OVERFLOW_JS } from '../main/overflow';

/** Faux écran, pour les essais. */
const SCREEN = (t: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 800"><rect width="1280" height="800" fill="#dfe6e2"/><rect x="120" y="90" width="760" height="520" rx="10" fill="#fff"/><rect x="120" y="90" width="760" height="44" rx="10" fill="#48605a"/><text x="150" y="119" font-family="sans-serif" font-size="20" fill="#fff">${t}</text><text x="160" y="220" font-family="sans-serif" font-size="34" fill="#24302c">Notes de la classe de 3e</text><rect x="160" y="260" width="600" height="14" fill="#cfd8d4"/><rect x="160" y="296" width="520" height="14" fill="#cfd8d4"/></svg>`;
let b: Promise<any> | undefined;
/** Une machine d'essai chargée peut mettre plus de 30 s à démarrer Chrome ; un démarrage manqué n'est pas gardé en mémoire. */
export const browser = () => (b ??= launch().catch(() => launch()).catch(e => { b = undefined; throw e; }));
const launch = async () => {
  if (process.platform === 'win32') return (await import('puppeteer-core')).default.launch({ executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', headless: true, timeout: 90_000, args: ['--no-sandbox'] });
  process.env.AWS_LAMBDA_JS_RUNTIME ??= 'nodejs22.x';
  const c = (await import('@sparticuz/chromium')).default, p = (await import('puppeteer-core')).default;
  return p.launch({ args: [...c.args, '--no-sandbox'], executablePath: await c.executablePath(), headless: 'shell' as any, timeout: 90_000 });
};
export const closeBrowser = async () => { const x = b; b = undefined; await (await x?.catch(() => undefined))?.close(); };

export function chromiumHost(documentsDir: string, over: Partial<Host> = {}): Host & { opened: string[]; trashed: string[]; notes: { title: string; body: string; open: () => void; closed: boolean }[]; away: boolean } {
  let saved = ''; const key = randomBytes(32), opened: string[] = [], trashed: string[] = [], notes: { title: string; body: string; open: () => void; closed: boolean }[] = [];
  return {
    notes, away: false, notify(n, open) { const x = { ...n, open, closed: false }; notes.push(x); return () => { x.closed = true; }; }, watching() { return !this.away; }, focusMain() { opened.push('fenêtre principale'); },
    opened, trashed, fetch: (...a) => fetch(...a), canEncrypt: () => true, documentsDir, version: '1.0.0',
    encrypt(s) { const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', key, iv); return Buffer.concat([iv, c.update(s, 'utf8'), c.final(), c.getAuthTag()]); },
    decrypt(x) { const d = createDecipheriv('aes-256-gcm', key, x.subarray(0, 12)); d.setAuthTag(x.subarray(-16)); return Buffer.concat([d.update(x.subarray(12, -16)), d.final()]).toString('utf8'); },
    async htmlToPdf(html) {
      const pg = await (await browser()).newPage();
      try { await pg.setViewport({ width: 658, height: 1000 }); await pg.emulateMediaType('print'); await pg.setContent(html, { waitUntil: 'load' }); await pg.evaluate('document.fonts.ready.then(()=>1)'); const overflow = await pg.evaluate(OVERFLOW_JS); return { pdf: Buffer.from(await pg.pdf({ preferCSSPageSize: true, printBackground: true, outline: true, tagged: true })), overflow }; } finally { await pg.close(); }
    },
    async svgToPng(svg, width, height) {
      const pg = await (await browser()).newPage();
      try { await pg.setViewport({ width: Math.ceil(width), height: Math.ceil(height) }); await pg.setContent(`<style>*{margin:0}svg{width:100vw;height:100vh;display:block}</style>${svg}`); return Buffer.from(await pg.screenshot({ type: 'png' })); } finally { await pg.close(); }
    },
    async inspectPage(url, s) {
      const pg = await (await browser()).newPage(), errors: string[] = [];
      try {
        pg.on('pageerror', (e: any) => errors.push(e.message)); pg.on('console', (m: any) => m.type() === 'error' && errors.push(m.text())); pg.on('requestfailed', (r: any) => errors.push(`Échec : ${r.url()}`));
        await pg.setViewport({ width: s.width, height: s.height, isMobile: s.mobile, hasTouch: s.mobile });
        await pg.goto(url, { waitUntil: 'load', timeout: 20000 }); await new Promise(r => setTimeout(r, 500));
        const r = await pg.evaluate(() => ({ title: document.title, text: document.body?.innerText.slice(0, 3000) ?? '', overflowX: document.documentElement.scrollWidth > innerWidth + 1 }));
        return { url, ...r, errors, screenshot: Buffer.from(await pg.screenshot({ type: 'jpeg', quality: 70 })).toString('base64') };
      } finally { await pg.close(); }
    },
    async openPath(p) { opened.push(p); }, async openExternal(u) { opened.push(u); }, showInFolder(p) { opened.push(p); },
    async trash(p) { trashed.push(p); await fs.rm(p, { recursive: true }); },
    pickFolder: async () => path.join(documentsDir, 'Choisi'), pickFiles: async f => (f && saved ? [saved] : []), saveAs: async n => (saved = path.join(documentsDir, n)),
    whisper: (process.env.WHISPER_EXE ?? '').split(path.delimiter).filter(Boolean), mediaStatus: () => 'granted', openMediaSettings: async k => { opened.push('ms-settings:' + k); },
    captureSources: async () => ['Écran entier', 'Bloc-notes', 'Navigateur'].map((name, i) => ({ id: `${i ? 'window' : 'screen'}:${i}`, name, kind: i ? 'window' as const : 'screen' as const, thumb: 'data:image/svg+xml,' + encodeURIComponent(SCREEN(name)) })),
    async capture(id) { return this.svgToPng(SCREEN(id), 1280, 800); },
    ...over,
  };
}
