import { app, BrowserWindow, dialog, ipcMain, Menu, protocol, session, shell } from 'electron';
import { promises as fs, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createApi, Studio } from '../core/studio';
import { inside, StudioError, toPublic } from '../core/util';
import type { Goto } from '../shared/types';
import { MINI, problem } from '../shared/shortcut';
import { Mini } from './mini';
import { electronHost } from './platform';
import { updates } from './updates';

app.setName('Agent Studio'); app.setPath('userData', path.join(app.getPath('appData'), 'Agent Studio')); app.setAppUserModelId('studio.agent.app');
const DATA = path.join(app.getPath('userData'), 'donnees'), UI = path.join(__dirname, '..', 'ui'), ORIGIN = 'app://studio';
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);
const MIME: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf' };
const PRELOAD = path.join(__dirname, 'preload.cjs');
let mini: Mini | undefined, win: BrowserWindow | undefined, studio: Studio | undefined, closing = false, disposed = false;

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.on('window-all-closed', () => app.quit());
  // On enregistre tout et on arrête les programmes lancés avant de quitter.
  app.on('before-quit', e => { closing = true; if (disposed || !studio) return; e.preventDefault(); void Promise.race([studio.dispose(), new Promise(r => setTimeout(r, 4000))]).finally(() => { disposed = true; app.quit(); }); });
  void app.whenReady().then(start).catch(e => { dialog.showErrorBox('Agent Studio', `L’application n’a pas pu démarrer.\n\n${e?.message ?? e}`); app.exit(1); });
}

async function start() {
  Menu.setApplicationMenu(null); studio = new Studio(electronHost(() => win), DATA); let startError: unknown; await studio.init().catch(e => { startError = e; });
  const s = studio, to = (w: BrowserWindow | undefined, k: string, d: unknown) => { if (w && !w.isDestroyed()) w.webContents.send('event', k, d); };
  // « command » ne concerne que la fenêtre principale ; le reste tient les deux fenêtres à jour.
  const send = (k: string, d: unknown) => { to(win, k, d); if (k !== 'command') to(mini?.win, k, d); }; s.onAny(send);
  const m = mini = new Mini({ url: ORIGIN + '/?mini', preload: PRELOAD, file: path.join(app.getPath('userData'), 'mini.json'), prepare: guard, shown: () => to(m.win, 'command', { name: 'shown' }) });
  const api: Record<string, (...a: any[]) => Promise<any>> = { ...(createApi(s) as any), ...updates({ emit: u => send('update', u), busy: () => s.agent.running().length > 0, before: async () => { await Promise.race([s.dispose(), new Promise(r => setTimeout(r, 8000))]); disposed = true; }, failed: () => { disposed = false; } }), 'window.theme': async (c: { ink: string; dark: boolean; title: string }) => { win?.setTitle(String(c.title)); if (process.platform === 'win32') win?.setTitleBarOverlay({ color: 'rgba(0,0,0,0)', symbolColor: String(c.ink), height: 45 }); },
    'mini.state': async () => m.view(), 'mini.show': async () => { m.show(); }, 'mini.hide': async () => { m.hide(); }, 'mini.size': async (h: number, tall: boolean) => { m.size(Number(h), tall === true); },
    'mini.set': async (x: { on: boolean; shortcut: string }) => {
      const on = x.on === true, shortcut = String(x.shortcut), bad = problem(shortcut); if (bad) throw new StudioError('shortcut', bad);
      if (!m.bind(on, shortcut)) throw new StudioError('shortcut', 'Un autre logiciel utilise déjà ce raccourci.', 'Choisissez une autre combinaison.');
      s.store.config.settings.mini = { on, shortcut }; await s.store.save(); return { mini: m.view(), settings: s.store.config.settings };
    },
    /** Depuis la mini-fenêtre : poursuivre dans la grande. */
    'window.main': async (g: Goto = {}) => { s.host.focusMain?.(); m.hide(false); to(win, 'command', { ...g, name: 'open' }); },
  };
  ipcMain.handle('call', async (e, name: string, args: unknown[]) => {
    // Seules les deux pages de l'application peuvent agir, jamais un site affiché dans l'aperçu.
    if (![win, mini?.win].some(w => w && !w.isDestroyed() && e.senderFrame === w.webContents.mainFrame) || !e.senderFrame?.url.startsWith(ORIGIN + '/')) return { e: { code: 'denied', message: 'Appel refusé.' } };
    if (startError && name === 'app.state') return { e: toPublic(startError) }; if (!Object.hasOwn(api, name) || !Array.isArray(args)) return { e: { code: 'internal', message: 'Action inconnue.' } };
    try { return { v: await api[name](...args) }; } catch (x) { const p = toPublic(x); if (p.code === 'internal') console.error(name, s.vault.redact(String((x as any)?.stack ?? x))); return { e: { ...p, message: s.vault.redact(p.message) } }; }
  });
  protocol.handle('app', async r => { const u = new URL(r.url), f = path.join(UI, u.pathname === '/' ? 'index.html' : decodeURIComponent(u.pathname)); if (u.host !== 'studio' || !inside(UI, f)) return new Response('', { status: 403 }); try { return new Response(new Uint8Array(await fs.readFile(f)), { headers: { 'content-type': MIME[path.extname(f)] ?? 'application/octet-stream' } }); } catch { return new Response('', { status: 404 }); } });
  const mine = (o?: string) => !!o && o.startsWith(ORIGIN), ok = ['media', 'clipboard-sanitized-write'];
  session.defaultSession.setPermissionRequestHandler((_w, p, cb, d) => cb(mine(d.requestingUrl) && d.isMainFrame !== false && ok.includes(p)));
  session.defaultSession.setPermissionCheckHandler((_w, p, o) => mine(o) && ok.includes(p));
  open(); const k = { ...MINI, ...s.store.config.settings.mini }; m.bind(k.on, k.shortcut);
}
/** Aucune page de l'application ne peut en ouvrir une autre. */
function guard(w: BrowserWindow) {
  w.webContents.setWindowOpenHandler(({ url }) => { if (/^https:/.test(url) && w.webContents.getURL().startsWith(ORIGIN) && w.isFocused()) void shell.openExternal(url); return { action: 'deny' }; });
  w.webContents.on('will-navigate', e => e.preventDefault()); w.webContents.on('will-attach-webview', e => e.preventDefault());
  w.webContents.on('render-process-gone', (_e, d) => { if (d.reason !== 'clean-exit' && !closing) w.webContents.reload(); });
}

function open() {
  const file = path.join(app.getPath('userData'), 'fenetre.json'); let b: any = {}; try { b = JSON.parse(readFileSync(file, 'utf8')); } catch { /* premier démarrage */ }
  win = new BrowserWindow({ width: Math.max(960, b.width || 1440), height: Math.max(620, b.height || 900), minWidth: 900, minHeight: 600, show: false, backgroundColor: '#f6f7f9', titleBarStyle: 'hidden', ...(process.platform === 'win32' ? { titleBarOverlay: { color: 'rgba(0,0,0,0)', symbolColor: '#1b2130', height: 45 } } : {}), webPreferences: { preload: PRELOAD, contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false } });
  const w = win; if (b.max) w.maximize(); w.once('ready-to-show', () => w.show());
  guard(w);
  // Fermer la grande fenêtre ferme l'application, même si la mini-fenêtre existe encore.
  w.on('closed', () => { mini?.destroy(); app.quit(); });
  w.on('close', e => {
    if (!closing && studio?.agent.running().length) { const r = dialog.showMessageBoxSync(w, { type: 'question', buttons: ['Continuer le travail', 'Arrêter et quitter'], defaultId: 0, cancelId: 0, title: 'Agent Studio', message: 'Une tâche est en cours.', detail: 'Les fichiers déjà modifiés sont conservés et peuvent être annulés plus tard.' }); if (r === 0) return e.preventDefault(); }
    try { writeFileSync(file, JSON.stringify({ ...w.getNormalBounds(), max: w.isMaximized() })); } catch { /* sans gravité */ }
  });
  void w.loadURL(ORIGIN + '/');
}
