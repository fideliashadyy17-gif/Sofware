/** Banc d'essai : l'interface et le vrai noyau dans un navigateur, avec un faux modèle. Écoute uniquement sur cette machine. */
import { promises as fs } from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createApi, Studio } from '../core/studio';
import { toPublic } from '../core/util';
import { chromiumHost } from './chromium';
import { demoBrain } from './demo';
import { mockLlm } from './mock-llm';

const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf' };
async function main() {
  const base = process.env.BANC ?? (await fs.mkdtemp(path.join(os.tmpdir(), 'banc-'))), port = Number(process.env.PORT ?? 4700), llm = await mockLlm(demoBrain, port + 1);
  const s = new Studio(chromiumHost(path.join(base, 'Documents')), path.join(base, 'donnees')); await s.init(); s.store.config.providers[0].baseUrl = llm.url;
  const api: any = { ...createApi(s), 'window.theme': async () => {}, 'update.state': async () => ({ status: 'unsupported' }), 'update.check': async () => ({ status: 'unsupported' }), 'update.install': async () => {}, 'banc.update': async (x: any) => { s.emit('update', x); } };
  const ui = path.join(__dirname, 'ui'), clients = new Set<http.ServerResponse>(); s.onAny((k, d) => { for (const c of clients) c.write(`data: ${JSON.stringify({ k, d })}\n\n`); });
  http.createServer(async (q, r) => {
    const u = new URL(q.url!, 'http://x');
    if (u.pathname === '/events') { r.writeHead(200, { 'content-type': 'text/event-stream' }); r.write(':\n\n'); clients.add(r); q.on('close', () => clients.delete(r)); return; }
    if (u.pathname === '/api') { let b = ''; for await (const c of q) b += c; const { name, args } = JSON.parse(b); let out; try { if (!Object.hasOwn(api, name)) throw new Error('Action inconnue'); out = { v: await api[name](...args.map((x: any) => (x === null ? undefined : x))) }; } catch (e) { out = { e: toPublic(e) }; } r.writeHead(200, { 'content-type': 'application/json' }); return r.end(JSON.stringify(out)); }
    const f = path.join(ui, u.pathname === '/' ? 'index.html' : path.normalize(u.pathname)); try { const x = await fs.readFile(f); r.writeHead(200, { 'content-type': TYPES[path.extname(f)] ?? 'application/octet-stream' }); r.end(x); } catch { r.writeHead(404); r.end(); }
  }).listen(port, '127.0.0.1', () => console.log(`Banc d'essai : http://127.0.0.1:${port} (données : ${base})`));
}
void main();
