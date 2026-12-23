import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { Host } from '../host';
import { isSensitive } from '../permissions';
import { IGNORED, sleep, StudioError } from '../util';
import { api } from './http';

export class Vercel {
  constructor(private host: Host, private token: () => string, private base = 'https://api.vercel.com') {}
  private call = (p: string, o: any = {}) => api(this.host, 'Vercel', this.base + p, this.token(), o);
  me = async () => { const u = (await this.call('/v2/user')).user; return (u.username ?? u.email) as string; };
  projects = async () => ((await this.call('/v9/projects?limit=50')).projects as any[]).map(p => ({ id: p.id, name: p.name, framework: p.framework, url: p.targets?.production?.url }));
  deployments = async (project?: string) => ((await this.call(`/v6/deployments?limit=20${project ? `&projectId=${encodeURIComponent(project)}` : ''}`)).deployments as any[]).map(d => ({ id: d.uid, name: d.name, url: `https://${d.url}`, state: d.state ?? d.readyState, target: d.target, created: d.created }));
  async logs(id: string) {
    const ev = await this.call(`/v3/deployments/${encodeURIComponent(id)}/events?limit=-1`); const l = (Array.isArray(ev) ? ev : []).map((e: any) => ({ type: e.type, text: String(e.text ?? e.payload?.text ?? '') })).filter(e => e.text);
    const err = l.filter(e => e.type === 'stderr' || /error|erreur|failed/i.test(e.text)); return { errors: err.slice(-60).map(e => e.text), tail: l.slice(-40).map(e => e.text) };
  }
  async collect(root: string) {
    const out: { file: string; full: string; size: number }[] = []; const skipped: string[] = [];
    const walk = async (d: string): Promise<void> => { for (const e of await fs.readdir(d, { withFileTypes: true })) { const f = path.join(d, e.name), rel = path.relative(root, f).split(path.sep).join('/'); if (e.isDirectory()) { if (!IGNORED.has(e.name)) await walk(f); } else if (e.isFile()) { if (isSensitive(f)) skipped.push(rel); else out.push({ file: rel, full: f, size: (await fs.stat(f)).size }); } } };
    await walk(root); if (!out.length) throw new StudioError('deploy', 'Le dossier à déployer est vide.'); if (out.length > 3000) throw new StudioError('deploy', 'Trop de fichiers à déployer (plus de 3 000).'); return { files: out, skipped };
  }
  /** Envoie les fichiers, crée le déploiement, puis attend le résultat et lit les erreurs éventuelles. */
  async deploy(root: string, name: string, production: boolean, signal: AbortSignal, onState?: (s: string) => void) {
    const { files, skipped } = await this.collect(root), list: { file: string; sha: string; size: number }[] = [];
    for (const f of files) { const b = await fs.readFile(f.full), s = createHash('sha1').update(b).digest('hex'); await this.call('/v2/files', { method: 'POST', body: b, signal, headers: { 'content-type': 'application/octet-stream', 'x-vercel-digest': s } }); list.push({ file: f.file, sha: s, size: b.length }); onState?.(`${list.length}/${files.length} fichiers envoyés`); }
    let framework: string | null = null; try { const p = JSON.parse(await fs.readFile(path.join(root, 'package.json'), 'utf8')), d = { ...p.dependencies, ...p.devDependencies }; framework = d.next ? 'nextjs' : d.vite ? 'vite' : d.astro ? 'astro' : d['react-scripts'] ? 'create-react-app' : null; } catch { /* site statique */ }
    const slug = name.toLowerCase().normalize('NFD').replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'agent-studio';
    let d = await this.call('/v13/deployments?skipAutoDetectionConfirmation=1', { method: 'POST', signal, body: { name: slug, files: list, projectSettings: { framework }, ...(production ? { target: 'production' } : {}) } });
    for (let i = 0; i < 200 && !['READY', 'ERROR', 'CANCELED'].includes(d.readyState); i++) { onState?.(String(d.readyState)); await sleep(this.base.includes('127.0.0.1') ? 20 : 3000, signal); d = await this.call(`/v13/deployments/${d.id}`, { signal }); }
    return { id: d.id as string, url: `https://${d.url}`, state: d.readyState as string, skipped, logs: d.readyState === 'READY' ? undefined : await this.logs(d.id).catch(() => undefined) };
  }
}
