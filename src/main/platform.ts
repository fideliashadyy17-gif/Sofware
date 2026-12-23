/** Services d'Electron fournis au noyau : chiffrement, PDF, captures, dialogues. */
import { app, BrowserWindow, desktopCapturer, dialog, net, Notification, safeStorage, screen, session, shell, systemPreferences } from 'electron';
import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Host } from '../core/host';
import { StudioError } from '../core/util';
import { OVERFLOW_JS } from './overflow';

/** Gardées en mémoire, sinon le clic sur la notification serait perdu. */
const shown = new Set<Notification>();
const limit = <T>(p: Promise<T>, ms: number, what: string) => { let t: NodeJS.Timeout; return Promise.race([p, new Promise<never>((_, j) => { t = setTimeout(() => j(new Error(`${what} : délai dépassé.`)), ms); })]).finally(() => clearTimeout(t)); };

/** Fenêtre invisible et isolée. `web` : accès au réseau (aperçu), sinon tout est coupé (documents). */
async function hidden<T>(size: { width: number; height: number }, web: boolean, fn: (w: BrowserWindow) => Promise<T>): Promise<T> {
  const s = session.fromPartition(web ? `apercu-${randomUUID()}` : 'documents');
  s.setPermissionRequestHandler((_w, _p, cb) => cb(false)); s.on('will-download', e => e.preventDefault());
  if (!web) s.webRequest.onBeforeRequest((d, cb) => cb({ cancel: !/^(file|data|blob|devtools):/.test(d.url) }));
  const w = new BrowserWindow({ ...size, useContentSize: true, show: false, frame: false, webPreferences: { session: s, sandbox: true, contextIsolation: true, nodeIntegration: false, offscreen: true, backgroundThrottling: false } });
  w.webContents.setAudioMuted(true); w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  try { w.webContents.debugger.attach('1.3'); return await fn(w); } finally { if (!w.isDestroyed()) w.destroy(); }
}
async function withPage<T>(html: string, size: { width: number; height: number }, fn: (w: BrowserWindow) => Promise<T>) {
  const f = path.join(app.getPath('temp'), `agent-studio-${randomUUID()}.html`); await fs.writeFile(f, html);
  try { return await hidden(size, false, async w => { await limit(w.loadURL(pathToFileURL(f).href), 60_000, 'Mise en page'); await w.webContents.executeJavaScript('document.fonts.ready.then(()=>1)'); return fn(w); }); } finally { await fs.rm(f, { force: true }).catch(() => {}); }
}
const shot = async (w: BrowserWindow, format: 'png' | 'jpeg') => Buffer.from((await limit(w.webContents.debugger.sendCommand('Page.captureScreenshot', { format, ...(format === 'jpeg' ? { quality: 72 } : {}) }), 20_000, 'Capture')).data, 'base64');

export function electronHost(win: () => BrowserWindow | undefined): Host {
  const ask = (o: Electron.OpenDialogOptions) => { const w = win(); return w ? dialog.showOpenDialog(w, o) : dialog.showOpenDialog(o); };
  return {
    // Passe par le réseau de Chromium : le proxy et les certificats de Windows sont respectés.
    fetch: ((u: any, o: any) => net.fetch(u, o)) as typeof fetch,
    canEncrypt: () => safeStorage.isEncryptionAvailable(), encrypt: s => safeStorage.encryptString(s), decrypt: b => safeStorage.decryptString(b),
    htmlToPdf: html => withPage(html, { width: 658, height: 1000 }, async w => {
      await w.webContents.debugger.sendCommand('Emulation.setEmulatedMedia', { media: 'print' }); const overflow = await w.webContents.executeJavaScript(OVERFLOW_JS);
      return { overflow, pdf: await limit(w.webContents.printToPDF({ preferCSSPageSize: true, printBackground: true, generateTaggedPDF: true, generateDocumentOutline: true }), 120_000, 'Export PDF') };
    }),
    svgToPng: (svg, width, height) => withPage(`<!doctype html><meta charset="utf-8"><style>*{margin:0}html{overflow:hidden}svg{width:100vw;height:100vh;display:block}</style>${svg}`, { width: Math.ceil(width), height: Math.ceil(height) }, async w => { await w.webContents.debugger.sendCommand('Emulation.setDeviceMetricsOverride', { width: Math.ceil(width), height: Math.ceil(height), deviceScaleFactor: 1, mobile: false }); return shot(w, 'png'); }),
    inspectPage: (url, z) => hidden({ width: z.width, height: z.height }, true, async w => {
      const errors: string[] = [], d = w.webContents.debugger, urls = new Map<string, string>();
      d.on('message', (_e, m, p) => { if (m === 'Runtime.exceptionThrown') errors.push(p.exceptionDetails.exception?.description?.split('\n')[0] ?? p.exceptionDetails.text); if (m === 'Runtime.consoleAPICalled' && p.type === 'error') errors.push(p.args.map((a: any) => a.value ?? a.description ?? '').join(' ')); if (m === 'Network.requestWillBeSent') urls.set(p.requestId, p.request.url); if (m === 'Network.loadingFailed' && !p.canceled) errors.push(`Échec : ${urls.get(p.requestId) ?? ''} ${p.errorText}`); if (m === 'Network.responseReceived' && p.response.status >= 400) errors.push(`${p.response.status} : ${p.response.url}`); });
      // Sans page chargée, le débogueur ne répond pas.
      await limit(w.loadURL('about:blank'), 10_000, 'Ouverture'); await d.sendCommand('Runtime.enable'); await d.sendCommand('Network.enable'); await d.sendCommand('Emulation.setDeviceMetricsOverride', { width: z.width, height: z.height, deviceScaleFactor: 1, mobile: z.mobile });
      await limit(w.loadURL(url), 25_000, 'Ouverture de la page').catch(e => { errors.push(e.message); }); await new Promise(r => setTimeout(r, 700));
      const r = await limit(w.webContents.executeJavaScript(`({title:document.title,text:(document.body?.innerText||'').slice(0,3000),overflowX:document.documentElement.scrollWidth>innerWidth+1})`), 10_000, 'Lecture de la page');
      return { url, ...r, errors, screenshot: (await shot(w, 'jpeg').catch(() => undefined))?.toString('base64') };
    }),
    async openPath(p) { const e = await shell.openPath(p); if (e) throw new Error(`Ouverture impossible : ${e}`); }, async openExternal(u) { if (!/^(https?|mailto):/i.test(u)) throw new Error('Adresse non autorisée.'); await shell.openExternal(u); }, showInFolder: p => shell.showItemInFolder(p), trash: p => shell.trashItem(p),
    pickFolder: async () => (await ask({ title: 'Choisir le dossier du projet', properties: ['openDirectory', 'createDirectory'] })).filePaths[0] ?? null, pickFiles: async f => (await ask({ properties: f ? ['openFile'] : ['openFile', 'multiSelections'], ...(f && { filters: [f] }) })).filePaths,
    saveAs: async name => { const w = win(), o = { defaultPath: path.join(app.getPath('documents'), name) }, r = await (w ? dialog.showSaveDialog(w, o) : dialog.showSaveDialog(o)); return r.canceled ? null : r.filePath; },
    whisper: ['rapide', 'courante', 'compatible'].map(n => path.join(process.resourcesPath, 'voix', n, 'whisper-cli.exe')),
    mediaStatus: k => systemPreferences.getMediaAccessStatus(k),
    openMediaSettings: k => shell.openExternal({ microphone: 'ms-settings:privacy-microphone', camera: 'ms-settings:privacy-webcam', sound: 'ms-settings:sound' }[k]),
    async captureSources() { const own = win()?.getMediaSourceId(), l = await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 320, height: 200 } }); return l.filter(s => s.id !== own && !s.thumbnail.isEmpty()).map(s => ({ id: s.id, name: s.name, kind: s.id.startsWith('screen') ? 'screen' as const : 'window' as const, thumb: s.thumbnail.toDataURL() })); },
    /** Agent Studio s'efface le temps d'une capture d'écran, pour montrer ce qu'il y a derrière. */
    async capture(id) {
      const w = win(), full = id.startsWith('screen'), size = screen.getAllDisplays().reduce((m, d) => ({ width: Math.max(m.width, Math.round(d.size.width * d.scaleFactor)), height: Math.max(m.height, Math.round(d.size.height * d.scaleFactor)) }), { width: 1280, height: 720 }), was = !!w?.isVisible();
      const seen = BrowserWindow.getAllWindows().filter(x => x !== w && x.isVisible());
      if (full && was) { w!.hide(); for (const x of seen) x.hide(); await new Promise(r => setTimeout(r, 380)); }
      try { const s = (await desktopCapturer.getSources({ types: [full ? 'screen' : 'window'], thumbnailSize: size })).find(x => x.id === id); if (!s || s.thumbnail.isEmpty()) throw new StudioError('capture', 'Cette fenêtre n’est plus visible.', 'Rouvrez-la, puis recommencez.'); return s.thumbnail.toPNG(); } finally { if (full && was) { for (const x of seen) x.showInactive(); w!.show(); w!.focus(); } }
    },
    notify(n, open) {
      if (!Notification.isSupported()) return () => {}; const x = new Notification({ ...n, silent: false }); shown.add(x); const end = () => { shown.delete(x); };
      x.on('click', () => { end(); open(); }); x.on('close', end); x.on('failed', end); x.show(); const w = win(); if (w && !w.isDestroyed() && !w.isFocused()) { w.flashFrame(true); w.once('focus', () => w.flashFrame(false)); }
      return () => { end(); x.close(); };
    },
    watching: () => !!BrowserWindow.getFocusedWindow(),
    focusMain() { const w = win(); if (!w || w.isDestroyed()) return; if (w.isMinimized()) w.restore(); w.show(); w.focus(); },
    documentsDir: app.getPath('documents'), version: app.getVersion(),
  };
}
