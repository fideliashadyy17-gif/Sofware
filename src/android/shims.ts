/** Le moteur Node d'Android est en version 18 et sans données de langue (Intl). Ce fichier, chargé en premier, comble ce qui manque. */
import { webcrypto } from 'node:crypto';
declare const __NFD__: string;
const g = globalThis as any;
if (!g.crypto) g.crypto = webcrypto;
if (!(AbortSignal as any).any) (AbortSignal as any).any = (l: AbortSignal[]) => { const c = new AbortController(), off = () => l.forEach(s => s.removeEventListener('abort', on)), on = (e: Event) => { c.abort((e.target as AbortSignal).reason); off(); }; for (const s of l) { if (s.aborted) { c.abort(s.reason); break; } s.addEventListener('abort', on); } return c.signal; };
if (!Array.prototype.toSorted) Object.defineProperty(Array.prototype, 'toSorted', { value(this: any[], f: any) { return [...this].sort(f); }, configurable: true, writable: true });
if (!Array.prototype.toReversed) Object.defineProperty(Array.prototype, 'toReversed', { value(this: any[]) { return [...this].reverse(); }, configurable: true, writable: true });
if (!(Promise as any).withResolvers) (Promise as any).withResolvers = () => { let resolve: any, reject: any; const promise = new Promise((r, j) => { resolve = r; reject = j; }); return { promise, resolve, reject }; };

if (typeof g.Intl === 'undefined') {
  // Accents : « é » se sépare en « e » + accent, comme avec les données de langue.
  const nfd = new Map<string, string>(JSON.parse(__NFD__)), nfc = new Map([...nfd].map(([a, b]) => [b, a]));
  String.prototype.normalize = function (f = 'NFC') { const s = String(this); if (/D$/.test(f)) return s.replace(/[\u00c0-\u1eff]/g, c => nfd.get(c) ?? c); let o = s; for (let i = 0; i < 2; i++) o = o.replace(/[A-Za-z\u00c0-\u1eff][\u0300-\u036f]/g, c => nfc.get([...c].map(x => nfd.get(x) ?? x).join('')) ?? c); return o; };
  const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  String.prototype.localeCompare = function (b: string) { const x = plain(String(this)), y = plain(String(b)); return x < y ? -1 : x > y ? 1 : String(this) < b ? -1 : String(this) > b ? 1 : 0; };
  const J = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'], M = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'], two = (n: number) => String(n).padStart(2, '0');
  Date.prototype.toLocaleDateString = function (l?: any, o?: any) { const d = this as Date; return l === 'sv' ? `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}` : o?.dateStyle === 'full' ? `${J[d.getDay()]} ${d.getDate()} ${M[d.getMonth()]} ${d.getFullYear()}` : `${two(d.getDate())}/${two(d.getMonth() + 1)}/${d.getFullYear()}`; };
  Number.prototype.toLocaleString = function () { const n = Number(this), [a, b] = String(Math.round(Math.abs(n) * 1000) / 1000).split('.'); return (n < 0 ? '-' : '') + a.replace(/\B(?=(\d{3})+$)/g, '\u202f') + (b ? ',' + b : ''); };
  // Sans données de langue, TextDecoder refuse l'option « fatal » : on vérifie nous-mêmes.
  const D = g.TextDecoder; const copy = (b: any) => (b === undefined ? Buffer.alloc(0) : ArrayBuffer.isView(b) ? Buffer.from(b.buffer, b.byteOffset, b.byteLength) : Buffer.from(b));
  g.TextDecoder = class { private d: any; encoding: string; fatal: boolean; ignoreBOM: boolean;
    constructor(e = 'utf-8', o: any = {}) { this.fatal = !!o.fatal; this.ignoreBOM = !!o.ignoreBOM; this.encoding = String(e).toLowerCase(); this.d = /^(latin1|iso-8859-1|windows-1252|ascii)$/.test(this.encoding) ? { decode: (b: any) => copy(b).toString('latin1') } : new D(e, { ignoreBOM: this.ignoreBOM }); }
    decode(b?: any, o?: any) { const t = this.d.decode(b ?? new Uint8Array(), o); if (this.fatal && !o?.stream && /^utf-?8$/.test(this.encoding) && t.includes('\ufffd')) { const x = copy(b), y = Buffer.from(t, 'utf8'); if (Math.abs(x.length - y.length) > 3 || !x.subarray(x.length - Math.min(x.length, y.length)).equals(y.subarray(y.length - Math.min(x.length, y.length)))) throw new TypeError('Données UTF-8 invalides'); } return t; } };
}
