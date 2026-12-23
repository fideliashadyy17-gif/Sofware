import type { Danger, Decision, Grant, PermAction, PermissionRequest } from '../shared/types';
import type { Journal, Store } from './store';
import { StudioError, uid } from './util';

const RULES: [Danger, RegExp][] = [
  ['delete', /(^|[\s&|;(])(rm|rmdir|rd|del|erase|unlink|shred|rimraf|remove-item|ri|clear-content|format|cipher)(\.exe)?(\s|$)|\bgit\s+(clean|reset\s+--hard|checkout\s+(--\s|\.)|restore|branch\s+-d|stash\s+(drop|clear))|\s-delete\b|\brobocopy\b.*\/(mir|purge)|\bdrop\s+(table|database|schema)\b/i],
  ['publish', /\bgit\s+push\b|\b(npm|pnpm|yarn|bun)\s+publish\b|\b(vercel|netlify|wrangler|supabase|firebase|flyctl|heroku|surge)\b|\bgh\s+(release|pr|repo|api|workflow|secret)\b|\bdocker\s+push\b|\btwine\b/i],
  ['install', /\b(npm|pnpm|yarn|bun)\s+(-\S+\s+)*(i|install|add|ci|update|upgrade|remove|uninstall|rm|link|create|init|exec|dlx|x)\b|(^|[\s&|;(])yarn\s*($|[&|;])|\b(npx|bunx|pnpx|uvx)\b|\b(pip3?|pipx|uv|conda|gem|cargo|go|composer|dotnet|winget|choco|scoop|apt(-get)?|brew|dnf|yum)\s+(\S+\s+)*?(install|add|uninstall|remove|upgrade|require|get|sync)\b|\bmsiexec\b|\badd-appxpackage\b|\binstall-(module|package|script)\b/i],
  ['system', /(^|[\s&|;(])(reg|sc|net|netsh|schtasks|bcdedit|diskpart|shutdown|taskkill|setx|icacls|takeown|attrib|wmic|powercfg|runas|sudo|su|doas|mklink|dism|sfc|regedit|regsvr32|rundll32|systemctl|service|kill|pkill|killall|chown|chmod|mount|vssadmin|wevtutil|fsutil)(\.exe)?(\s|$)|\b(set-executionpolicy|stop-process|stop-computer|restart-computer|new-service|set-service|set-itemproperty|new-itemproperty|disable-\w+|enable-\w+|start-process)\b/i],
  ['opaque', /\b(powershell|pwsh|cmd|wscript|cscript|mshta|bash|sh|zsh|wsl)(\.exe)?\s|\b(node|deno|bun|python3?|py|ruby|perl|php)(\.exe)?\s+(\S+\s+)*?(-e|-c|-p|-r|--eval|--print|eval)\b|\b(iex|invoke-expression|invoke-webrequest|iwr|irm|invoke-restmethod|curl|wget|certutil|bitsadmin|eval)\b|-enc(odedcommand)?\b|%\w+:~|\bfor\s+\/f\b/i],
];

export const DANGER_LABEL: Record<Danger, string> = {
  delete: 'Suppression', install: 'Installation', system: 'Modification du système', publish: 'Publication en ligne',
  database: 'Modification d’une base de données', opaque: 'Commande difficile à vérifier', sensitive: 'Fichier sensible',
};

/** Classe une commande et calcule la portée d'une autorisation « Pour ce projet ». */
export function classifyCommand(cmd: string): { danger?: Danger; key: string; label: string } {
  const raw = cmd.trim(), flat = raw.replace(/["'^`]/g, '');
  const danger = RULES.find(([, r]) => r.test(raw) || r.test(flat))?.[0];
  const exact = { danger, key: '=' + raw, label: `La commande exacte « ${raw.length > 90 ? raw.slice(0, 90) + '…' : raw} »` };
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
  private pending = new Map<string, { req: PermissionRequest; done: (d: Decision) => void }>();
  constructor(private store: Store, private journal: Journal, private emit: (e: 'permission' | 'permissionDone', d: any) => void) {}

  list = () => [...this.pending.values()].map(p => p.req);

  /** Demande l'accord de l'utilisateur. Rejette si refusé. */
  async require(r: Omit<PermissionRequest, 'id'>, signal: AbortSignal): Promise<void> {
    const log = (text: string, result: 'ok' | 'denied') => this.journal.add({ kind: 'autorisation', sessionId: r.sessionId, projectId: r.projectId, text: `${text} : ${r.title} — ${r.detail}`, result });
    if (signal.aborted) throw new StudioError('aborted', 'Arrêté.');
    if (!r.danger && this.store.config.grants.some(g => grantCovers(g, r))) return;
    const req = { ...r, id: uid() };
    const d = await new Promise<Decision>(res => {
      const on = () => finish('deny');
      const finish = (x: Decision) => { signal.removeEventListener('abort', on); if (this.pending.delete(req.id)) this.emit('permissionDone', { id: req.id }); res(x); };
      this.pending.set(req.id, { req, done: finish });
      signal.addEventListener('abort', on, { once: true });
      this.emit('permission', req);
    });
    if (signal.aborted) throw new StudioError('aborted', 'Arrêté.');
    if (d === 'deny') { void log('Refusé', 'denied'); throw new StudioError('denied', 'L’utilisateur a refusé cette action.'); }
    if (d === 'project' && !req.danger) {
      this.store.config.grants.push({ id: uid(), projectId: r.projectId, action: r.action, key: r.key, label: r.label, createdAt: Date.now() });
      await this.store.save();
    }
    void log(d === 'project' && !req.danger ? 'Autorisé pour ce projet' : 'Autorisé une fois', 'ok');
  }
  answer(id: string, d: Decision) {
    const p = this.pending.get(id); if (!p) return;
    if (!['once', 'project', 'deny'].includes(d)) d = 'deny';
    p.done(d === 'project' && p.req.danger ? 'once' : d);
  }
  async revoke(id: string) {
    const g = this.store.config.grants.find(x => x.id === id); if (!g) return;
    this.store.config.grants = this.store.config.grants.filter(x => x.id !== id); await this.store.save();
    void this.journal.add({ kind: 'autorisation', projectId: g.projectId, text: `Autorisation révoquée : ${g.label}`, result: 'info' });
  }
}
