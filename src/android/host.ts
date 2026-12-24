/** Ce qu'Android fournit au noyau. Le noyau tourne dans Node ; Java répond par une liaison locale protégée par un jeton. */
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { promises as fs } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import type { Host } from '../core/host';
import { StudioError, uid } from '../core/util';
import { OVERFLOW_JS } from '../main/overflow';

/** Première réponse de Java. `key` : clé de chiffrement, gardée par le coffre d'Android (Keystore), jamais écrite en clair. */
export interface Hello { key: string | null; data: string; documents: string; cache: string; version: string; whisper: string[] }
export class Link {
  private wait = new Map<number, { r: (v: any) => void; j: (e: Error) => void }>(); private n = 0; private buf = ''; private first?: (h: Hello) => void;
  on: (k: string, v: any) => void = () => {};
  private constructor(private s: net.Socket) {
    s.setEncoding('utf8').on('data', (d: any) => { this.buf += d; for (let i; (i = this.buf.indexOf('\n')) >= 0;) { const l = this.buf.slice(0, i); this.buf = this.buf.slice(i + 1); if (l) this.read(JSON.parse(l)); } });
    s.on('error', () => {}); s.on('close', () => { for (const w of this.wait.values()) w.j(new Error('Android ne répond plus.')); this.wait.clear(); });
  }
  private read(m: any) { if (m.hello) return this.first?.(m.hello); if (m.on) return this.on(m.on, m.v); const w = this.wait.get(m.id); if (!w) return; this.wait.delete(m.id); if (m.e) w.j(new StudioError('android', m.e)); else w.r(m.v); }
  static open(port: number, token: string, http: number) { return new Promise<{ link: Link; hello: Hello }>((r, j) => { const s = net.connect(port, '127.0.0.1'), l = new Link(s); s.once('error', j); l.first = hello => r({ link: l, hello }); s.once('connect', () => s.write(JSON.stringify({ token, port: http }) + '\n')); }); }
  ask<T = any>(m: string, a: Record<string, unknown> = {}): Promise<T> { return new Promise((r, j) => { const id = ++this.n; this.wait.set(id, { r, j }); this.s.write(JSON.stringify({ id, m, a }) + '\n'); }); }
}

export function androidHost(l: Link, h: Hello): Host & { media: (k: string) => Promise<string>; away: boolean } {
  const key = h.key ? Buffer.from(h.key, 'base64') : undefined, need = () => { if (!key) throw new StudioError('vault', 'Le coffre d’Android n’est pas disponible.'); return key; };
  const temp = async <T>(ext: string, f: (p: string) => Promise<T>) => { const p = path.join(h.cache, `${uid('t')}.${ext}`); try { return await f(p); } finally { await fs.rm(p, { force: true }).catch(() => {}); } };
  let n = 0; const open = new Map<number, () => void>(); let shown = true;
  l.on = (k, v) => { if (k === 'watching') shown = v; if (k === 'tap') open.get(v)?.(); };
  const PICK: Record<string, string> = { zip: 'application/zip' };
  return {
    phone: true, away: false, fetch: (...a) => fetch(...a), documentsDir: h.documents, version: h.version, whisper: h.whisper, canEncrypt: () => !!key,
    encrypt(s) { const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', need(), iv); return Buffer.concat([iv, c.update(s, 'utf8'), c.final(), c.getAuthTag()]); },
    decrypt(x) { const d = createDecipheriv('aes-256-gcm', need(), x.subarray(0, 12)); d.setAuthTag(x.subarray(-16)); return Buffer.concat([d.update(x.subarray(12, -16)), d.final()]).toString('utf8'); },
    htmlToPdf: html => temp('html', p => temp('pdf', async out => { await fs.writeFile(p, html); const r = await l.ask<string>('pdf', { html: p, out, js: OVERFLOW_JS }); return { pdf: await fs.readFile(out), overflow: JSON.parse(r || '[]') }; })),
    svgToPng: async (svg, w, hh) => Buffer.from(await l.ask<string>('png', { svg, w: Math.ceil(w), h: Math.ceil(hh) }), 'base64'),
    inspectPage: (url, s) => temp('jpg', async out => { const r = await l.ask<any>('inspect', { url, w: s.width, h: s.height, out }); return { url, title: r.title ?? '', text: r.text ?? '', errors: r.errors ?? [], overflowX: !!r.overflowX, screenshot: await fs.readFile(out).then(b => b.toString('base64'), () => undefined) }; }),
    openPath: p => l.ask('open', { path: p }), openExternal: url => l.ask('web', { url }), showInFolder: p => { void l.ask('share', { path: p }).catch(() => {}); },
    /** Android n'a pas de corbeille : les fichiers d'un projet restent récupérables dans « Historique ». */
    trash: async p => { await fs.rm(p, { recursive: true }); },
    pickFolder: async () => h.documents,
    pickFiles: f => l.ask('pick', { mime: PICK[f?.extensions[0] ?? ''] ?? '*/*' }),
    saveAs: async name => { const d = path.join(h.cache, 'partage'); await fs.mkdir(d, { recursive: true }); return path.join(d, name); },
    saved: async p => { try { return await l.ask<boolean>('save', { path: p, name: path.basename(p) }); } finally { await fs.rm(p, { force: true }).catch(() => {}); } },
    mediaStatus: () => '', media: k => l.ask('media', { kind: k }), openMediaSettings: () => l.ask('settings'),
    captureSources: async () => [], capture: async () => { throw new StudioError('capture', 'La capture d’écran n’existe pas sur téléphone.'); },
    notify(x, tap) { const id = ++n; open.set(id, tap); void l.ask('notify', { id, ...x }).catch(() => {}); return () => { open.delete(id); void l.ask('unnotify', { id }).catch(() => {}); }; },
    watching: () => shown, focusMain: () => {},
  };
}
