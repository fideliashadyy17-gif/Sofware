import git from 'isomorphic-git';
import fs from 'node:fs';
import path from 'node:path';
import type { Host } from '../host';
import { isSensitive } from '../permissions';
import { StudioError } from '../util';
import { api } from './http';

const API = 'https://api.github.com';
/** GitHub sans dépendre de Git : isomorphic-git est intégré à l'application. */
export class GitHub {
  constructor(private host: Host, private token: () => string, private base = API) {}
  private call = (p: string, o: any = {}) => api(this.host, 'GitHub', this.base + p, this.token(), { ...o, headers: { 'x-github-api-version': '2022-11-28', accept: 'application/vnd.github+json' } });
  me = async () => (await this.call('/user')).login as string;
  repos = async () => ((await this.call('/user/repos?sort=updated&per_page=50')) as any[]).map(r => ({ name: r.full_name, private: r.private, branch: r.default_branch, url: r.clone_url, description: r.description }));

  /** Client HTTP pour isomorphic-git, fondé sur la même pile réseau que l'application. */
  private http = { request: async ({ url, method, headers, body }: any) => {
    const parts: Uint8Array[] = []; if (body) for await (const c of body) parts.push(c);
    let r: Response; try { r = await this.host.fetch(url, { method, headers, body: parts.length ? Buffer.concat(parts) : undefined }); } catch { throw new StudioError('network', 'Connexion à GitHub impossible.', 'Vérifiez votre connexion Internet.'); }
    const buf = new Uint8Array(await r.arrayBuffer());
    return { url: r.url || url, method, statusCode: r.status, statusMessage: r.statusText, headers: Object.fromEntries(r.headers), body: (async function* () { yield buf; })() };
  } };
  private auth = () => ({ http: this.http as any, onAuth: () => ({ username: 'x-access-token', password: this.token() }), onAuthFailure: () => ({ cancel: true }) });
  private wrap = async <T>(f: () => Promise<T>): Promise<T> => { try { return await f(); } catch (e: any) {
    if (e instanceof StudioError) throw e;
    if (e.code === 'HttpError' || e.code === 'UserCanceledError') throw new StudioError('key_refused', 'GitHub a refusé l’accès à ce dépôt.', 'Le jeton doit avoir le droit de lire et d’écrire le contenu (« Contents »).');
    if (e.code === 'PushRejectedError') throw new StudioError('push', 'GitHub a refusé l’envoi : la branche distante a changé.', 'Utilisez un autre nom de branche.');
    throw new StudioError('git', `Git : ${e.message}`); } };

  isRepo = (dir: string) => fs.existsSync(path.join(dir, '.git'));
  clone = (dir: string, url: string) => this.wrap(async () => {
    if (!/^https?:\/\//.test(url)) url = `https://github.com/${url.replace(/^\/|\.git$/g, '')}.git`;
    if (fs.existsSync(dir) && fs.readdirSync(dir).length) throw new StudioError('git', 'Le dossier de destination n’est pas vide.');
    fs.mkdirSync(dir, { recursive: true }); await git.clone({ fs, dir, url, singleBranch: true, depth: 50, ...this.auth() }); return (await git.currentBranch({ fs, dir })) || 'main';
  });
  async status(dir: string) {
    if (!this.isRepo(dir)) throw new StudioError('git', 'Ce projet n’est pas un dépôt Git.', 'Clonez d’abord un dépôt GitHub.');
    const m = await git.statusMatrix({ fs, dir }), changed = m.filter(([, h, w, s]) => !(h === 1 && w === 1 && s === 1)).map(([f, h, w]) => ({ file: f, state: h === 0 ? 'ajouté' : w === 0 ? 'supprimé' : 'modifié' }));
    return { branch: (await git.currentBranch({ fs, dir })) || '(détaché)', changed, remote: (await git.listRemotes({ fs, dir }))[0]?.url ?? '' };
  }
  private slug = (remote: string) => { const m = /github\.com[/:]([^/]+\/[^/]+?)(\.git)?$/.exec(remote); return m?.[1]; };
  async defaultBranch(dir: string) {
    const { remote } = await this.status(dir), s = this.slug(remote); if (s) return (await this.call(`/repos/${s}`)).default_branch as string;
    const i = await this.wrap(() => git.getRemoteInfo({ url: remote, ...this.auth() })); return (i.HEAD ?? 'refs/heads/main').replace('refs/heads/', '');
  }
  /** Enregistre tout et envoie sur une branche séparée. La branche principale est toujours refusée. */
  push = (dir: string, branch: string, message: string) => this.wrap(async () => {
    if (!/^[\w][\w./-]{0,100}$/.test(branch) || branch.includes('..')) throw new StudioError('git', 'Nom de branche invalide.');
    const main = await this.defaultBranch(dir); if ([main, 'main', 'master'].includes(branch)) throw new StudioError('git', `L’envoi direct sur « ${branch} » est bloqué.`, 'Choisissez une branche séparée, par exemple « agent/ma-modification ».');
    const st = await this.status(dir), secret = st.changed.filter(c => c.state !== 'supprimé' && isSensitive(c.file)); if (secret.length) throw new StudioError('git', `Envoi bloqué : ${secret.map(s => s.file).join(', ')} peut contenir des secrets.`, 'Ajoutez ces fichiers à .gitignore.');
    const has = (await git.listBranches({ fs, dir })).includes(branch), cur = await git.currentBranch({ fs, dir });
    if (cur !== branch) { if (has) throw new StudioError('git', `La branche locale « ${branch} » existe déjà.`, 'Choisissez un autre nom.'); await git.branch({ fs, dir, ref: branch }); await git.writeRef({ fs, dir, ref: 'HEAD', value: `refs/heads/${branch}`, symbolic: true, force: true }); }
    for (const c of st.changed) c.state === 'supprimé' ? await git.remove({ fs, dir, filepath: c.file }) : await git.add({ fs, dir, filepath: c.file });
    const who = this.slug(st.remote) ? await this.me().catch(() => 'agent-studio') : 'agent-studio';
    if (st.changed.length) await git.commit({ fs, dir, message, author: { name: who, email: `${who}@users.noreply.github.com` } });
    const r = await git.push({ fs, dir, ref: branch, remoteRef: `refs/heads/${branch}`, ...this.auth() }); if (!r.ok) throw new StudioError('push', 'GitHub a refusé l’envoi.', r.error ?? undefined);
    const s = this.slug(st.remote); return { branch, files: st.changed.length, url: s ? `https://github.com/${s}/tree/${branch}` : st.remote };
  });
  async pullRequest(dir: string, title: string, body: string) {
    const st = await this.status(dir), s = this.slug(st.remote); if (!s) throw new StudioError('git', 'Ce dépôt n’est pas hébergé sur GitHub.');
    const base = await this.defaultBranch(dir); return (await this.call(`/repos/${s}/pulls`, { method: 'POST', body: { title, body, head: st.branch, base } })).html_url as string;
  }
}
