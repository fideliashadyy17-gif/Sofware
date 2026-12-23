import { BrowserWindow, globalShortcut, screen } from 'electron';
import type { MiniState } from '../shared/types';

/** Petite fenêtre toujours au-dessus des autres logiciels, ouverte par un raccourci valable partout dans Windows. */
export class Mini {
  win?: BrowserWindow; private state: MiniState = { on: false, shortcut: '', ok: false }; private moved = false; private quitting = false; private height = 190;
  constructor(private o: { url: string; preload: string; prepare: (w: BrowserWindow) => void; shown: () => void }) {}
  view = () => ({ ...this.state });
  /** Change le raccourci. Si un autre logiciel l'utilise déjà, l'ancien reste actif et on renvoie faux. */
  bind(on: boolean, shortcut: string) {
    const old = this.state; if (old.ok && old.on) globalShortcut.unregister(old.shortcut);
    const take = (k: string) => { try { return globalShortcut.register(k, () => this.toggle()); } catch { return false; } };
    if (!on) { this.state = { on, shortcut, ok: true }; this.hide(); return true; }
    if (take(shortcut)) { this.state = { on, shortcut, ok: true }; return true; }
    this.state = old.on && old.ok && old.shortcut !== shortcut ? { ...old, ok: take(old.shortcut) } : { on, shortcut, ok: false }; return false;
  }
  toggle() { if (this.win?.isVisible() && this.win.isFocused()) this.hide(); else this.show(); }
  /** Windows laisse le clavier à une fenêtre cachée : on le rend d'abord au logiciel placé juste dessous. */
  hide(back = true) {
    const w = this.win; if (!w || w.isDestroyed()) return;
    if (back && process.platform === 'win32' && w.isVisible() && w.isFocused()) { w.setAlwaysOnTop(false); w.blur(); }
    w.hide();
  }
  show(): void {
    const w = this.win && !this.win.isDestroyed() ? this.win : this.create();
    if (!this.moved) { const a = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea, [x] = w.getSize(); w.setPosition(Math.round(a.x + (a.width - x) / 2), Math.round(a.y + a.height * 0.16)); }
    else { const b = w.getBounds(), a = screen.getDisplayMatching(b).workArea; if (b.x > a.x + a.width - 60 || b.x + b.width < a.x + 60 || b.y < a.y || b.y > a.y + a.height - 60) { this.moved = false; return this.show(); } }
    w.setAlwaysOnTop(true, 'pop-up-menu'); w.show(); w.focus(); this.o.shown();
  }
  /** La fenêtre suit son contenu, sans sortir de l'écran. */
  size(h: number) {
    const w = this.win; if (!w || w.isDestroyed() || !(h > 0)) return; const b = w.getBounds(), a = screen.getDisplayMatching(b).workArea; this.height = Math.round(Math.max(120, Math.min(h, a.height - 40))); if (b.height === this.height) return;
    const was = this.moved; w.setBounds({ ...b, y: Math.max(a.y, Math.min(b.y, a.y + a.height - this.height - 8)), height: this.height }); this.moved = was;
  }
  destroy() { this.quitting = true; globalShortcut.unregisterAll(); if (this.win && !this.win.isDestroyed()) this.win.destroy(); }
  private create() {
    const w = this.win = new BrowserWindow({ width: 640, height: this.height, minWidth: 460, show: false, frame: false, resizable: true, maximizable: false, minimizable: false, fullscreenable: false, skipTaskbar: true, alwaysOnTop: true, title: 'Agent Studio, mini-fenêtre', backgroundColor: '#ffffff', webPreferences: { preload: this.o.preload, contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false } });
    this.o.prepare(w); w.on('will-move', () => { this.moved = true; }); w.on('close', e => { if (!this.quitting) { e.preventDefault(); this.hide(); } }); void w.loadURL(this.o.url); return w;
  }
}
