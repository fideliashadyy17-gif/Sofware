import { promises as fs, watch, type FSWatcher } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { IGNORED, inside, isSensitiveServe } from './preview-util';
import { realish } from './util';

const MIME: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.avif': 'image/avif', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.mp3': 'audio/mpeg', '.mp4': 'video/mp4', '.webm': 'video/webm', '.wasm': 'application/wasm', '.pdf': 'application/pdf', '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8', '.xml': 'application/xml' };
const LIVE = `<script>(()=>{const e=new EventSource('/__live');e.onmessage=()=>location.reload()})()</script>`;

/** Serveur d'aperçu local à un projet, avec rechargement automatique. */
export class Preview {
  private servers = new Map<string, { url: string; close: () => void; poke?: () => void }>();
  constructor(private onChange: (projectId: string) => void) {}

  async start(projectId: string, root: string): Promise<string> {
    const hit = this.servers.get(projectId); if (hit) return hit.url;
    const real = await realish(root), clients = new Set<http.ServerResponse>(); let port = 0;
    const srv = http.createServer(async (req, res) => {
      const end = (c: number, b: string) => { res.writeHead(c, { 'content-type': 'text/html; charset=utf-8' }); res.end(b); };
      try {
        // Bloque les sites extérieurs qui viseraient ce serveur par détournement DNS.
        if (![`127.0.0.1:${port}`, `localhost:${port}`].includes(req.headers.host ?? '')) return end(403, 'Accès refusé');
        if (req.method !== 'GET' && req.method !== 'HEAD') return end(405, 'Méthode non autorisée');
        const u = new URL(req.url ?? '/', 'http://x');
        if (u.pathname === '/__live') { res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' }); res.write(':\n\n'); clients.add(res); req.on('close', () => clients.delete(res)); return; }
        let f = await realish(path.join(real, decodeURIComponent(u.pathname)));
        if (!inside(real, f) || isSensitiveServe(path.relative(real, f))) return end(403, 'Accès refusé');
        let st = await fs.stat(f).catch(() => null);
        if (st?.isDirectory()) { if (!u.pathname.endsWith('/')) { res.writeHead(302, { location: u.pathname + '/' }); return res.end(); } f = path.join(f, 'index.html'); st = await fs.stat(f).catch(() => null); }
        if (!st) return end(404, `<body style="font:16px system-ui;padding:40px;color:#555">Aucune page à cette adresse. Créez un fichier <b>index.html</b> dans le projet.${LIVE}</body>`);
        const type = MIME[path.extname(f).toLowerCase()] ?? 'application/octet-stream';
        let body: Buffer | string = await fs.readFile(f);
        if (type.startsWith('text/html')) { const h = body.toString('utf8'), i = h.lastIndexOf('</body>'); body = i >= 0 ? h.slice(0, i) + LIVE + h.slice(i) : h + LIVE; }
        res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' }); res.end(req.method === 'HEAD' ? undefined : body);
      } catch { end(500, 'Erreur de lecture'); }
    });
    await new Promise<void>((r, j) => { srv.once('error', j); srv.listen(0, '127.0.0.1', r); });
    port = (srv.address() as any).port;
    let w: FSWatcher | undefined, t: NodeJS.Timeout | undefined; const again = () => { clearTimeout(t); t = setTimeout(() => { for (const c of clients) c.write('data: 1\n\n'); }, 180); };
    try {
      w = watch(real, { recursive: true }, (_e, name) => {
        if (name && String(name).split(/[\\/]/).some(s => IGNORED.has(s))) return;
        clearTimeout(t); t = setTimeout(() => { for (const c of clients) c.write('data: 1\n\n'); this.onChange(projectId); }, 180);
      });
      w.on('error', () => {});
    } catch { /* surveillance indisponible : l'aperçu reste rechargeable à la main */ }
    const url = `http://127.0.0.1:${port}/`;
    this.servers.set(projectId, { url, ...(w ? {} : { poke: again }), close: () => { clearTimeout(t); w?.close(); for (const c of clients) c.end(); srv.close(); srv.closeAllConnections(); } });
    return url;
  }
  /** Sans surveillance du dossier (Android), le noyau signale lui-même ses modifications. */
  poke(projectId: string) { this.servers.get(projectId)?.poke?.(); }
  stop(projectId: string) { this.servers.get(projectId)?.close(); this.servers.delete(projectId); }
  stopAll() { for (const id of [...this.servers.keys()]) this.stop(id); }
}
