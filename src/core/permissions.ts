import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { Access, Danger, Decision, Grant, PermAction, PermissionRequest } from '../shared/types';
import type { Journal, Store } from './store';
import { inside, isWin, StudioError, uid } from './util';

const RULES: [Danger, RegExp][] = [
  ['delete', /(^|[\s&|;(])(rm|rmdir|rd|del|erase|unlink|shred|rimraf|remove-item|ri|clear-content|format|cipher)(\.exe)?(\s|$)|\bgit\s+(clean|reset\s+--hard|checkout\s+(--\s|\.)|restore|branch\s+-d|stash\s+(drop|clear))|\s-delete\b|\brobocopy\b.*\/(mir|purge)|\bdrop\s+(table|database|schema)\b/i],
  ['publish', /\bgit\s+push\b|\b(npm|pnpm|yarn|bun)\s+publish\b|\b(vercel|netlify|wrangler|supabase|firebase|flyctl|heroku|surge)\b|\bgh\s+(release|pr|repo|api|workflow|secret)\b|\bdocker\s+push\b|\btwine\b|(^|[\s&|;(])(scp|sftp|ftp|rsync|ssh)(\.exe)?\s/i],
  ['database', /(^|[\s&|;(])(psql|mysql|mariadb|sqlite3|mongo|mongosh|sqlcmd|redis-cli|pg_restore|mysqladmin|dropdb|createdb)(\.exe)?(\s|$)|\bprisma\s+(migrate|db)\b|\b(knex|sequelize|typeorm|drizzle-kit)\s+\S*(migrat|push|seed|undo|drop|sync)|\balembic\s+(up|down)grade\b|manage\.py\s+(migrate|flush)/i],
  ['install', /\b(npm|pnpm|yarn|bun)\s+(-\S+\s+)*(i|install|add|ci|update|upgrade|remove|uninstall|rm|link|create|init|exec|dlx|x)\b|(^|[\s&|;(])yarn\s*($|[&|;])|\b(npx|bunx|pnpx|uvx)\b|\b(pip3?|pipx|uv|conda|gem|cargo|go|composer|dotnet|winget|choco|scoop|apt(-get)?|brew|dnf|yum)\s+(\S+\s+)*?(install|add|uninstall|remove|upgrade|require|get|sync)\b|\bmsiexec\b|\badd-appxpackage\b|\binstall-(module|package|script)\b/i],
  ['system', /(^|[\s&|;(])(reg|sc|net|netsh|schtasks|bcdedit|diskpart|shutdown|taskkill|setx|icacls|takeown|attrib|wmic|powercfg|runas|sudo|su|doas|mklink|dism|sfc|regedit|regsvr32|rundll32|systemctl|service|kill|pkill|killall|chown|chmod|mount|vssadmin|wevtutil|fsutil)(\.exe)?(\s|$)|\b(set-executionpolicy|stop-process|stop-computer|restart-computer|new-service|set-service|set-itemproperty|new-itemproperty|disable-\w+|enable-\w+|start-process)\b/i],
  ['opaque', /\b(powershell|pwsh|cmd|wscript|cscript|mshta|bash|sh|zsh|wsl)(\.exe)?\s|\b(node|deno|bun|python3?|py|ruby|perl|php)(\.exe)?\s+(\S+\s+)*?(-e|-c|-p|-r|--eval|--print|eval)\b|\b(iex|invoke-expression|invoke-webrequest|iwr|irm|invoke-restmethod|curl|wget|certutil|bitsadmin|eval)\b|-enc(odedcommand)?\b|%\w+:~|\bfor\s+\/f\b/i],
];

export const DANGER_LABEL: Record<Danger, string> = {
  delete: 'Suppression', install: 'Installation', system: 'Modification du système', publish: 'Publication en ligne',
  database: 'Modification d’une base de données', opaque: 'Commande difficile à vérifier', sensitive: 'Fichier sensible',
};

/** Effets sans retour cachés dans du code ou une commande : effacer, formater, envoyer en ligne, modifier une base. */
const FINAL = /\b(diskpart|clear-disk|format-volume|initialize-disk|remove-partition|wbadmin|sdelete|clear-recyclebin|rmtree|rmsync|rmdirsync|unlinksync|removedirs)\b|\bvssadmin\s+delete|\breg\s+delete|\bfs(\/promises)?['")\s]*\.\s*(promises\.)?(rm|unlink|rmdir)\b|\bos\.(remove|unlink|rmdir)\b|\.unlink\(|\[(system\.)?io\.(file|directory)\]::delete|\.delete\(\s*\$?(true|recurse)|\bdrop\s+(table|database|schema|view|column)\b|\btruncate\s+(table\s+)?\w+\s*;|\bdelete\s+from\b|\binsert\s+into\b|\balter\s+table\b|\bupdate\s+[\w."`]+\s+set\b|\s-e(nc|ncodedcommand|c)?\s+[a-z0-9+/=]{24,}|frombase64string|\bbase64\s+(-d|--decode)|\b(curl|wget|iwr|irm|invoke-(webrequest|restmethod))(\.exe)?\b.*(--(data|form|upload-file|post-|json)|--request[\s=]+"?(post|put|patch|delete)|-method\s+"?(post|put|patch|delete)|\s-(body|infile)\b)/i;
/** Options courtes de curl : la casse compte (« -f » et « -F » n'ont pas le même sens). */
const UPLOAD = /\bcurl(\.exe)?\b.*\s-[A-Za-z]*([dFT](\s|@|"|'|$)|X\s*["']?(POST|PUT|PATCH|DELETE))/;
const isFinal = (t: string) => FINAL.test(t) || UPLOAD.test(t);
const FINAL_KIND = new Set<Danger>(['delete', 'publish', 'database']);
const SHELL_IN_CODE = /\brm\s+-|\brmdir\s+\/s|\bdel\s+\/|\bremove-item\b|\bgit\s+push\b|\bnpm\s+publish\b/i;
/** La commande cite un endroit hors du dossier de travail : elle sort du mode « Partiel ». */
const ESCAPES = isWin ? /(^|[\s"'=(>])([a-z]:|\\\\|~|%\w+%|\$env:|\$home)|\.\.([\\/]|\s|"|$)/i : /(^|[\s"'=(>])(\/|~|\$\w|[a-z]:\\)|\.\.([\\/]|\s|"|$)/i;
export const staysInside = (cmd: string) => !ESCAPES.test(cmd);

/** Lit les scripts lancés par une commande : un effacement peut s'y cacher. Contrôle au mieux, pas une garantie. */
export async function scriptIsFinal(cmd: string, cwd: string): Promise<boolean> {
  const seen = new Set<string>();
  const scan = async (c: string, depth: number): Promise<boolean> => {
    for (const m of c.matchAll(/"([^"]+)"|'([^']+)'|([^\s"'&|;<>()]+)/g)) {
      const t = m[1] ?? m[2] ?? m[3]; if (!/\.(m?[jt]sx?|cjs|cts|py|ps1|psm1|bat|cmd|sh|rb|php|pl|sql|vbs)$/i.test(t)) continue;
      const f = path.resolve(cwd, t); if (seen.has(f)) continue; seen.add(f);
      const b = await fs.readFile(f, 'utf8').catch(() => ''); if (b.length > 1_000_000) return true;
      if (isFinal(b) || SHELL_IN_CODE.test(b) || (/\.(ps1|psm1|bat|cmd|sh)$/i.test(t) && b.split(/\r?\n/).some(l => classifyCommand(l).final))) return true;
    }
    if (depth > 0 && /\b(npm|pnpm|yarn|bun)\b/i.test(c)) {
      const s = await fs.readFile(path.join(cwd, 'package.json'), 'utf8').then(x => JSON.parse(x).scripts ?? {}, () => ({})) as Record<string, string>;
      const names = [...c.matchAll(/\b(?:npm|pnpm|yarn|bun)\s+(?:-\S+\s+)*(?:run(?:-script)?\s+)?([\w:.-]+)/gi)].map(x => x[1] === 't' ? 'test' : x[1]);
      for (const n of names) for (const k of [`pre${n}`, n, `post${n}`]) { const x = s[k]; if (typeof x === 'string' && x !== c && (classifyCommand(x).final || await scan(x, depth - 1))) return true; }
    }
    return false;
  };
  return scan(cmd, 4);
}

/** Classe une commande et calcule la portée d'une autorisation « Pour ce projet ». `final` : effet sans retour. */
export function classifyCommand(cmd: string): { danger?: Danger; final?: boolean; key: string; label: string } {
  const raw = cmd.trim(), flat = raw.replace(/["'^`]/g, '');
  const hit = isFinal(raw) || isFinal(flat), danger = RULES.find(([, r]) => r.test(raw) || r.test(flat))?.[0] ?? (hit ? 'opaque' as const : undefined);
  // Toutes les catégories comptent : « npm i && git push » est une installation et une publication.
  const final = hit || RULES.some(([k, r]) => FINAL_KIND.has(k) && (r.test(raw) || r.test(flat)));
  const exact = { danger, final: final || undefined, key: '=' + raw, label: `La commande exacte « ${raw.length > 90 ? raw.slice(0, 90) + '…' : raw} »` };
  if (danger || /[&|;<>\n\r%`]|\$\(/.test(raw)) return exact;
  const t = raw.split(/\s+/);
  const prefix = (n: number) => ({ key: t.slice(0, n).join(' '), label: `Les commandes commençant par « ${t.slice(0, n).join(' ')} »` });
  if (/^(npm|pnpm|yarn|bun)$/.test(t[0])) return t[1] === 'run' && t[2] ? prefix(3) : t[1] === 'test' ? prefix(2) : exact;
  if (t[0] === 'git' && ['status', 'log', 'diff', 'show', 'add', 'commit'].includes(t[1])) return prefix(2);
  if (/^(dir|ls|type|cat|echo|findstr|grep|where|which|tree|head|tail)$/i.test(t[0])) return prefix(1);
  return exact;
}

export const grantCovers = (g: Grant, r: { projectId: string; action: PermAction; key: string }) =>
  g.projectId === r.projectId && g.action === r.action && g.key === r.key;

const SENSITIVE = /(^|[\\/])(\.env(\.(?!example|sample|template)[^\\/]+)?|\.npmrc|\.netrc|\.git-credentials|\.pypirc|id_(rsa|ed25519|ecdsa|dsa)|credentials(\.json)?|secrets?\.(json|ya?ml|toml)|[^\\/]+\.(pem|key|pfx|p12|kdbx|ppk))$|[\\/]\.(ssh|aws|gnupg|azure|kube)([\\/]|$)/i;
export const isSensitive = (p: string) => SENSITIVE.test(p);

export class Permissions {
  private pending = new Map<string, { req: PermissionRequest; where?: string; done: (d: Decision | 'level') => void }>();
  /** `hold` retient toute action pendant une pause ; `wait` signale qu'on attend l'utilisateur. */
  constructor(private store: Store, private journal: Journal, private emit: (e: 'permission' | 'permissionDone', d: any) => void, private hooks: { hold(id: string): Promise<void>; wait(id: string, on: boolean): void }) {}

  list = () => [...this.pending.values()].map(p => p.req);

  /** Accord donné d'avance par le niveau d'accès. L'irréversible n'est jamais couvert. */
  private covered(r: Omit<PermissionRequest, 'id'>, where?: string): Access['mode'] | undefined {
    const a = this.store.config.access; if (r.final) return;
    if (a.mode === 'full') return 'full';
    if (a.mode === 'partial' && where && a.folders.some(f => inside(f, where))) return 'partial';
  }

  /** Demande l'accord de l'utilisateur. Rejette si refusé. `where` : dossier ou fichier que le mode « Partiel » peut couvrir. */
  async require(x: Omit<PermissionRequest, 'id'>, signal: AbortSignal, where?: string): Promise<void> {
    const r = { ...x, final: x.final ?? (x.danger && FINAL_KIND.has(x.danger)) ?? undefined }; if (!r.final) delete r.final;
    const log = (text: string, result: 'ok' | 'denied') => this.journal.add({ kind: 'autorisation', sessionId: r.sessionId, projectId: r.projectId, text: `${text} : ${r.title} — ${r.detail}`, result });
    if (signal.aborted) throw new StudioError('aborted', 'Arrêté.');
    if (!r.danger && !r.final && this.store.config.grants.some(g => grantCovers(g, r))) return this.hooks.hold(r.sessionId);
    const lvl = this.covered(r, where);
    if (lvl) { await this.hooks.hold(r.sessionId); if (this.covered(r, where)) { void log(lvl === 'full' ? 'Autorisé par l’accès total' : 'Autorisé par l’accès partiel', 'ok'); return; } }
    const req = { ...r, id: uid() }; this.hooks.wait(r.sessionId, true);
    const d = await new Promise<Decision | 'level'>(res => {
      const on = () => finish('deny');
      const finish = (x: Decision | 'level') => { signal.removeEventListener('abort', on); if (this.pending.delete(req.id)) this.emit('permissionDone', { id: req.id }); res(x); };
      this.pending.set(req.id, { req, where, done: finish });
      signal.addEventListener('abort', on, { once: true });
      this.emit('permission', req);
    }).finally(() => this.hooks.wait(r.sessionId, false));
    if (signal.aborted) throw new StudioError('aborted', 'Arrêté.');
    if (d === 'deny') { void log('Refusé', 'denied'); throw new StudioError('denied', 'L’utilisateur a refusé cette action.'); }
    const keep = d === 'project' && !req.danger && !req.final;
    if (keep) {
      this.store.config.grants.push({ id: uid(), projectId: r.projectId, action: r.action, key: r.key, label: r.label, createdAt: Date.now() });
      await this.store.save();
    }
    void log(d === 'level' ? 'Autorisé par le nouveau niveau d’accès' : keep ? 'Autorisé pour ce projet' : 'Autorisé une fois', 'ok');
    await this.hooks.hold(r.sessionId);
  }
  answer(id: string, d: Decision) {
    const p = this.pending.get(id); if (!p) return;
    if (!['once', 'project', 'deny'].includes(d)) d = 'deny';
    p.done(d === 'project' && (p.req.danger || p.req.final) ? 'once' : d);
  }
  /** Le niveau d'accès vient de changer : les demandes déjà affichées qu'il couvre sont accordées. */
  recheck() { for (const p of [...this.pending.values()]) if (this.covered(p.req, p.where)) p.done('level'); }
  async revoke(id: string) {
    const g = this.store.config.grants.find(x => x.id === id); if (!g) return;
    this.store.config.grants = this.store.config.grants.filter(x => x.id !== id); await this.store.save();
    void this.journal.add({ kind: 'autorisation', projectId: g.projectId, text: `Autorisation révoquée : ${g.label}`, result: 'info' });
  }
}
