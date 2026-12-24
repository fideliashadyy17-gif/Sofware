/** Le noyau d'Agent MKDD sur Android : le même que sous Windows, dans Node, joint par l'interface sur l'adresse locale du téléphone. */
import './shims';
import { timingSafeEqual } from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import { createApi, Studio } from '../core/studio';
import { StudioError, toPublic } from '../core/util';
import type { PublicError, UpdateState } from '../shared/types';
import { forPhone } from '../shared/phone';
import { androidHost, Link } from './host';
import { newer } from './update';

process.on('uncaughtException', e => console.error('[noyau]', e?.stack ?? e)); process.on('unhandledRejection', (e: any) => console.error('[noyau]', e?.stack ?? e));
const ORIGIN = 'https://localhost', RELEASES = 'https://api.github.com/repos/fideliashadyy17-gif/Sofware/releases/latest';

async function main() {
  const [port, token] = [Number(process.argv[2]), process.argv[3]], secret = Buffer.from(token), same = (t: unknown) => { const b = Buffer.from(String(t ?? '')); return b.length === secret.length && timingSafeEqual(b, secret); };
  let api: any, boot: PublicError | undefined; const clients = new Set<http.ServerResponse>(), waiting: (() => void)[] = []; const ready = new Promise<void>(r => waiting.push(r));
  const server = http.createServer(async (q, r) => {
    // Une page affichée dans l'aperçu, ou une autre application du téléphone, n'a ni l'origine ni le jeton.
    const u = new URL(q.url ?? '/', 'http://x'), head = { 'access-control-allow-origin': ORIGIN, 'cache-control': 'no-store' }; if (q.headers.origin !== ORIGIN) { r.writeHead(403); return r.end(); }
    if (u.pathname === '/events' && same(u.searchParams.get('t'))) { r.writeHead(200, { ...head, 'content-type': 'text/event-stream' }); r.write(':\n\n'); clients.add(r); q.on('close', () => clients.delete(r)); return; }
    if (u.pathname !== '/api' || q.method !== 'POST') { r.writeHead(404, head); return r.end(); }
    const l: Buffer[] = []; for await (const c of q) l.push(c as Buffer); let x: any; try { x = JSON.parse(Buffer.concat(l).toString('utf8')); } catch { r.writeHead(400, head); return r.end(); }
    if (!same(x.t)) { r.writeHead(403, head); return r.end(); }
    await ready; let out: any;
    try { if (boot) throw new StudioError(boot.code, boot.message, boot.hint); if (!Object.hasOwn(api, x.name)) throw new StudioError('api', 'Action inconnue.'); out = { v: await api[x.name](...x.args.map((a: any) => (a === null ? undefined : a))) }; }
    catch (e) { const p = toPublic(e); out = { e: { ...p, message: forPhone(p.message), hint: p.hint && forPhone(p.hint) } }; }
    r.writeHead(200, { ...head, 'content-type': 'application/json' }); r.end(JSON.stringify(out));
  });
  server.requestTimeout = 0; await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
  const { link, hello } = await Link.open(port, token, (server.address() as any).port);
  try {
    const host = androidHost(link, hello), s = new Studio(host, path.join(hello.data)); await s.init();
    const send = (k: string, d: any) => { const m = `data: ${JSON.stringify({ k, d })}\n\n`; for (const c of clients) c.write(m); }; s.onAny((k, d) => {
      send(k, d);
      // Pendant une tâche, Android garde l'application active même écran éteint.
      if (k === 'run') void link.ask('busy', { on: s.agent.running().length > 0 }).catch(() => {});
    });
    // ── Mises à jour : l'APK est à côté de l'installateur Windows ; Android vérifie la signature et garde les données. ──
    let up: UpdateState = { status: 'idle' }, url = ''; const go = (x: UpdateState) => { up = x; send('update', x); return x; };
    const check = async () => { go({ status: 'checking' }); try { const r = await fetch(RELEASES, { headers: { accept: 'application/vnd.github+json', 'user-agent': 'AgentMKDD' }, signal: AbortSignal.timeout(20_000) }); if (!r.ok) throw 0; const j: any = await r.json(), a = j.assets?.find((y: any) => /\.apk$/.test(y.name)), v = String(j.tag_name).replace(/^v/, ''); url = a?.browser_download_url ?? ''; return go(url && newer(v, host.version) ? { status: 'ready', version: v } : { status: 'none' }); } catch { return go({ status: 'error', error: 'Recherche impossible. Vérifiez votre connexion Internet.' }); } };
    api = { ...createApi(s), 'media.status': (k: string) => host.media(k), 'window.theme': async (c: any) => { await link.ask('theme', { bg: c.bg, dark: c.dark }); }, 'update.state': async () => up, 'update.check': check, 'update.install': async () => { if (/^https:\/\/github\.com\//.test(url)) await host.openExternal(url); } };
    setTimeout(() => void check(), 5000); setInterval(() => void check(), 6 * 3600_000);
  } catch (e) { boot = toPublic(e); console.error('[noyau]', (e as any)?.stack ?? e); }
  waiting[0](); console.log('Noyau prêt.');
}
main().catch(e => console.error('[noyau]', e?.stack ?? e));
