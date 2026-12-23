import { afterAll, expect, test } from 'vitest';
import { execFileSync, spawn } from 'node:child_process';
import { promises as fs } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { GitHub } from '../src/core/connectors/github';
import { Mcp } from '../src/core/connectors/mcp';
import { Supabase } from '../src/core/connectors/supabase';
import { Vercel } from '../src/core/connectors/vercel';
import { Preview } from '../src/core/preview';
import { replaceOnce } from '../src/core/tools';
import { isWin } from '../src/core/util';
import { chromiumHost, closeBrowser } from '../src/harness/chromium';
import { tmp } from './util';
afterAll(closeBrowser);
const serve = async (h: http.RequestListener) => { const s = http.createServer(h); await new Promise<void>(r => s.listen(0, '127.0.0.1', r)); return { url: `http://127.0.0.1:${(s.address() as any).port}`, close: () => { s.closeAllConnections(); s.close(); } }; };
const body = async (q: http.IncomingMessage) => { const c: Buffer[] = []; for await (const x of q) c.push(x as Buffer); return Buffer.concat(c); };
const json = (r: http.ServerResponse, x: any, c = 200) => { r.writeHead(c, { 'content-type': 'application/json' }); r.end(JSON.stringify(x)); };

test('Git : cloner puis envoyer sur une branche séparée, jamais sur main', async () => {
  const base = await tmp(), g = (cwd: string, ...a: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const bare = path.join(base, 'depot.git'), seed = path.join(base, 'seed'); await fs.mkdir(seed); g(base, 'init', '--bare', '-b', 'main', bare); g(bare, 'config', 'http.receivepack', 'true'); g(seed, 'init', '-b', 'main'); await fs.writeFile(path.join(seed, 'LISEZ.md'), 'un\n'); await fs.writeFile(path.join(seed, 'vieux.txt'), 'x'); g(seed, 'add', '.'); g(seed, 'commit', '-m', 'init'); g(seed, 'push', bare, 'main');
  const auths: string[] = [], s = await serve(async (q, r) => { if (!q.headers.authorization) { r.writeHead(401, { 'www-authenticate': 'Basic' }); return r.end(); } auths.push(Buffer.from(q.headers.authorization.slice(6), 'base64').toString()); const u = new URL(q.url!, 'http://x'), b = await body(q); const p = spawn('git', ['http-backend'], { env: { ...process.env, GIT_PROJECT_ROOT: base, GIT_HTTP_EXPORT_ALL: '1', PATH_INFO: u.pathname, QUERY_STRING: u.search.slice(1), REQUEST_METHOD: q.method!, CONTENT_TYPE: q.headers['content-type'] ?? '', REMOTE_USER: 'x', CONTENT_LENGTH: String(b.length) } }); p.stdin.end(b); const out: Buffer[] = []; p.stdout.on('data', d => out.push(d)); p.on('close', () => { const o = Buffer.concat(out), i = o.indexOf('\r\n\r\n'); const h = Object.fromEntries(o.subarray(0, i).toString().split('\r\n').map(l => l.split(': ') as [string, string])); r.writeHead(parseInt(h.Status ?? '200'), h); r.end(o.subarray(i + 4)); }); });
  const gh = new GitHub(chromiumHost(base), () => 'jeton-test'), dir = path.join(base, 'copie'); expect(await gh.clone(dir, `${s.url}/depot.git`)).toBe('main');
  await fs.writeFile(path.join(dir, 'neuf.js'), 'x'); await fs.rm(path.join(dir, 'vieux.txt')); expect((await gh.status(dir)).changed.map(c => c.state).sort()).toEqual(['ajouté', 'supprimé']);
  await expect(gh.push(dir, 'main', 'm')).rejects.toThrow(/bloqué/); await fs.writeFile(path.join(dir, '.env'), 'S=1'); await expect(gh.push(dir, 'agent/essai', 'm')).rejects.toThrow(/secrets/); await fs.rm(path.join(dir, '.env'));
  expect(await gh.push(dir, 'agent/essai', 'Ajoute un fichier')).toMatchObject({ files: 2, branch: 'agent/essai' }); expect(g(bare, 'ls-tree', '--name-only', 'agent/essai').trim().split('\n')).toEqual(['LISEZ.md', 'neuf.js']); expect(g(bare, 'log', '--oneline', 'main').trim().split('\n')).toHaveLength(1);
  await fs.writeFile(path.join(dir, 'neuf.js'), 'y2'); expect((await gh.push(dir, 'agent/essai', 'Suite')).files).toBe(1); expect(auths[0]).toBe('x-access-token:jeton-test'); s.close();
});

test('Vercel : déploiement, erreurs lues, secrets exclus', async () => {
  const dir = await tmp(); await fs.writeFile(path.join(dir, 'index.html'), 'x'); await fs.writeFile(path.join(dir, '.env'), 'S'); let state = 'ERROR', posted: any, polls = 0; const up: string[] = [];
  const s = await serve(async (q, r) => { const b = await body(q); if (q.headers.authorization !== 'Bearer v') return json(r, { error: { message: 'no' } }, 401); if (q.url === '/v2/files') { up.push(String(q.headers['x-vercel-digest'])); return json(r, {}); } if (q.url!.startsWith('/v13/deployments?')) { posted = JSON.parse(b.toString()); return json(r, { id: 'dpl_1', url: 'x.vercel.app', readyState: 'BUILDING' }); } if (q.url === '/v13/deployments/dpl_1') return json(r, { id: 'dpl_1', url: 'x.vercel.app', readyState: ++polls > 1 ? state : 'BUILDING' }); if (q.url!.includes('/events')) return json(r, [{ type: 'stdout', text: 'build' }, { type: 'stderr', text: 'Module introuvable' }]); json(r, {}); });
  const v = new Vercel(chromiumHost(dir), () => 'v', s.url), sig = new AbortController().signal, d = await v.deploy(dir, 'Mon Site é', false, sig); expect(d).toMatchObject({ state: 'ERROR', skipped: ['.env'] }); expect(d.logs!.errors).toEqual(['Module introuvable']); expect(posted.name).toBe('mon-site-e'); expect(posted.target).toBeUndefined(); expect(posted.files.map((f: any) => f.file)).toEqual(['index.html']); expect(up).toHaveLength(1);
  state = 'READY'; expect((await v.deploy(dir, 'a', true, sig)).state).toBe('READY'); expect(posted.target).toBe('production'); await expect(new Vercel(chromiumHost(dir), () => 'faux', s.url).me()).rejects.toMatchObject({ code: 'key_refused' }); s.close();
});

test('Supabase : lecture seule réelle, clé de service jamais exposée', async () => {
  const q: any[] = [], s = await serve(async (rq, r) => { const b = await body(rq); q.push([rq.method, rq.url, b.length ? JSON.parse(b.toString()) : null, rq.headers.authorization]); if (rq.url!.includes('api-keys')) return json(r, [{ name: 'anon', api_key: 'pub' }, { name: 'service_role', api_key: 'SERVICE' }]); if (rq.url === '/auth/v1/admin/users') return json(r, { id: 'u1', email: 'a@b.c' }); json(r, [{ ok: 1 }]); });
  const x = new Supabase(chromiumHost(await tmp()), () => 'sb', s.url, () => s.url), ref = 'abcdefghijklmnopqrst'; await x.sql(ref, 'select 1', true); expect(q.at(-1)[2]).toEqual({ query: 'select 1', read_only: true }); await x.sql(ref, 'create table t()', false); expect(q.at(-1)[2].read_only).toBe(false);
  expect(JSON.stringify(await x.client(ref))).not.toMatch(/SERVICE/); expect(await x.createUser(ref, 'a@b.c', 'p')).toEqual({ id: 'u1', email: 'a@b.c' }); expect(q.at(-1)[3]).toBe('Bearer SERVICE'); expect(() => x.sql('../x', 's', true)).toThrow(/invalide/); s.close();
});

test('MCP : vrai serveur stdio', async () => {
  const f = path.join(process.cwd(), 'tests', `.mcp-${process.pid}.mjs`); await fs.writeFile(f, `import{McpServer}from'@modelcontextprotocol/sdk/server/mcp.js';import{StdioServerTransport}from'@modelcontextprotocol/sdk/server/stdio.js';const s=new McpServer({name:'t',version:'1'});s.registerTool('bonjour',{description:'Dit bonjour',annotations:{readOnlyHint:true}},async()=>({content:[{type:'text',text:'Bonjour '+process.env.QUI}]}));await s.connect(new StdioServerTransport());`);
  const m = new Mcp(chromiumHost(await tmp()), k => (k.endsWith('QUI') ? 'Camille' : undefined), () => {}); const st = await m.connect({ id: 'mabcd', name: 'Essai', transport: 'stdio', command: process.execPath, args: [f], enabled: true, envKeys: ['QUI'] }); expect(st).toMatchObject({ status: 'on', tools: [{ name: 'bonjour', readOnly: true }] });
  expect(m.defs()[0].name).toBe('mcp_abcd_bonjour'); expect((await m.call('mabcd', 'bonjour', {}, new AbortController().signal)).text).toBe('Bonjour Camille'); await m.closeAll(); await fs.rm(f); expect((await m.connect({ id: 'mz', name: 'z', transport: 'stdio', command: 'programme-absent-xyz', enabled: true })).status).toBe('error');
}, 60_000);

test('aperçu : rechargement, secrets et accès extérieurs bloqués', async () => {
  const dir = await tmp(); await fs.writeFile(path.join(dir, 'index.html'), '<body><h1>Un</h1><script>console.error("oups")</script></body>'); await fs.writeFile(path.join(dir, '.env'), 'S=1'); let ch = 0; const p = new Preview(() => ch++), u = await p.start('p', dir), h = chromiumHost(dir);
  expect(await (await fetch(u)).text()).toMatch(/__live/); expect((await fetch(u + '.env')).status).toBe(403); expect([403, 404]).toContain((await fetch(u + '..%2f..%2fetc%2fpasswd')).status);
  expect(await new Promise<number>(r => http.get({ host: '127.0.0.1', port: new URL(u).port, headers: { host: 'pirate.com' } }, x => { x.resume(); r(x.statusCode!); }))).toBe(403);
  const i = await h.inspectPage(u, { width: 390, height: 800, mobile: true }); expect(i.errors.join()).toMatch(/oups/); expect(i.text).toMatch('Un'); await new Promise(r => setTimeout(r, 300)); await fs.writeFile(path.join(dir, 'index.html'), 'Deux'); await new Promise(r => setTimeout(r, 700)); expect(ch).toBeGreaterThan(0); p.stopAll();
});
test('édition exacte, y compris avec les fins de ligne Windows', () => {
  expect(replaceOnce('a\r\nb\r\nc', 'a\nb', 'x\ny')).toBe('x\r\ny\r\nc'); expect(() => replaceOnce('aa', 'a', 'b')).toThrow(/2 fois/); expect(replaceOnce('aa', 'a', '$&', true)).toBe('$&$&'); expect(() => replaceOnce('a', 'z', '')).toThrow(/introuvable/);
}); void isWin;

test('MCP : vrai serveur HTTP avec jeton', async () => {
  const { McpServer } = await import('@modelcontextprotocol/sdk/server/mcp.js'), { StreamableHTTPServerTransport } = await import('@modelcontextprotocol/sdk/server/streamableHttp.js');
  const srv = await serve(async (q, r) => {
    if (q.headers.authorization !== 'Bearer jeton-mcp') { r.writeHead(401); return void r.end('non'); }
    const s = new McpServer({ name: 'h', version: '1' }); s.registerTool('heure', { description: 'Donne l’heure' }, async () => ({ content: [{ type: 'text', text: 'midi' }] }));
    const t = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined }); r.on('close', () => { void t.close(); }); await s.connect(t as any); await t.handleRequest(q, r);
  });
  const conf = { id: 'mhttp', name: 'Distant', transport: 'http' as const, url: srv.url + '/mcp', enabled: true };
  const m = new Mcp(chromiumHost(await tmp()), k => (k === 'mcp:mhttp:token' ? 'jeton-mcp' : undefined), () => {});
  expect(await m.connect(conf)).toMatchObject({ status: 'on', tools: [{ name: 'heure', readOnly: false }] }); expect((await m.call('mhttp', 'heure', {}, new AbortController().signal)).text).toBe('midi'); await m.closeAll();
  const bad = new Mcp(chromiumHost(await tmp()), () => undefined, () => {}); expect((await bad.connect(conf)).status).toBe('error'); expect((await bad.connect({ ...conf, url: 'http://exemple.org/mcp' })).error).toMatch(/https/); srv.close();
}, 60_000);
