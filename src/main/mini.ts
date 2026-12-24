import { BrowserWindow, globalShortcut, screen, type Rectangle } from 'electron';
import { readFileSync, writeFileSync } from 'node:fs';
import { fit, type Place } from '../shared/place';
import type { MiniState } from '../shared/types';

/**
 * Petite fenêtre toujours au-dessus des autres logiciels, ouverte par un raccourci valable partout dans Windows.
 * Seule la souris de l'utilisateur la déplace. L'application n'utilise jamais la position lue dans Windows pour la réécrire :
 * à 125 % ou 150 %, chaque lecture est arrondie, et ces arrondis répétés faisaient glisser la fenêtre hors de l'écran.
 */
export class Mini {
  win?: BrowserWindow; private state: MiniState = { on: false, shortcut: '', ok: false }; private quitting = false;
  /** Choix de l'utilisateur, en pixels indépendants de l'échelle. Absent : centrée en haut de l'écran. */
  private place?: Place; private want = 190; private tall = false; private last?: Rectangle; private hand: '' | 'move' | 'resize' = '';
  constructor(private o: { url: string; preload: string; file: string; prepare: (w: BrowserWindow) => void; shown: () => void }) {
    try { const p = JSON.parse(readFileSync(o.file, 'utf8')); if ([p.x, p.y, p.width].every(Number.isFinite)) this.place = p; } catch { /* jamais déplacée */ }
    const redo = () => { if (this.win && !this.win.isDestroyed() && this.win.isVisible() && !this.hand) this.apply(true); };
    screen.on('display-metrics-changed', redo); screen.on('display-removed', redo); screen.on('display-added', redo);
  }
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
    const w = this.win && !this.win.isDestroyed() ? this.win : this.create(), seen = w.isVisible();
    // Jamais déplacée : elle s'ouvre sur l'écran où se trouve la souris. Déjà ouverte : elle ne bouge pas.
    if (!seen) { if (!this.place) this.last = undefined; this.apply(true); }
    w.setAlwaysOnTop(true, 'pop-up-menu'); w.show(); w.focus(); this.o.shown();
  }
  /** Hauteur demandée par le contenu. `tall` : une conversation est ouverte. */
  size(h: number, tall: boolean) { if (!(h > 0)) return; this.want = Math.ceil(h); this.tall = tall; if (!this.hand) this.apply(); }
  destroy() { this.quitting = true; globalShortcut.unregisterAll(); if (this.win && !this.win.isDestroyed()) this.win.destroy(); }

  private area() { const p = this.place ?? this.last; return (p ? screen.getDisplayNearestPoint({ x: Math.round(p.x + p.width / 2), y: Math.round(p.y + 20) }) : screen.getDisplayNearestPoint(screen.getCursorScreenPoint())).workArea; }
  /** Place la fenêtre selon le choix de l'utilisateur, toujours entière dans l'écran. Sans changement, Windows n'est pas appelé. */
  private apply(force = false) {
    const w = this.win; if (!w || w.isDestroyed()) return; const r = fit(this.area(), this.place, this.want, this.tall), l = this.last;
    if (!force && l && l.x === r.x && l.y === r.y && l.width === r.width && l.height === r.height) return; this.last = r; w.setBounds(r);
  }
  /** La souris est relâchée : c'est le seul moment où la position est lue. */
  private release() {
    const w = this.win, hand = this.hand, l = this.last; this.hand = ''; if (!w || w.isDestroyed() || !hand || !l) return; const b = w.getBounds(), p = this.place ?? { x: l.x, y: l.y, width: l.width };
    this.place = hand === 'move' ? { ...p, x: b.x, y: b.y } : { ...p, x: b.x, y: b.y, width: b.width, ...(Math.abs(b.height - l.height) > 2 ? (this.tall ? { tall: b.height } : { low: b.height }) : {}) };
    this.last = { ...(hand === 'move' ? l : b), x: b.x, y: b.y }; this.apply(); const { x, y } = this.last!; this.place = { ...this.place, x, y };
    try { writeFileSync(this.o.file, JSON.stringify(this.place)); } catch { /* sans gravité */ }
  }
  private create() {
    const w = this.win = new BrowserWindow({ width: 640, height: 190, minWidth: 460, minHeight: 130, show: false, frame: false, resizable: true, maximizable: false, minimizable: false, fullscreenable: false, skipTaskbar: true, alwaysOnTop: true, title: 'Agent MKDD, mini-fenêtre', backgroundColor: '#ffffff', webPreferences: { preload: this.o.preload, contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false } });
    this.o.prepare(w); w.on('will-move', () => { this.hand ||= 'move'; }); w.on('will-resize', () => { this.hand = 'resize'; }); w.on('moved', () => this.release()); w.on('resized', () => this.release());
    w.on('close', e => { if (!this.quitting) { e.preventDefault(); this.hide(); } }); void w.loadURL(this.o.url); return w;
  }
}
