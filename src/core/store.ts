import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { Access, Grant, JournalEntry, McpServer, Project, Provider, Session, SessionMeta, Settings, Usage } from '../shared/types';
import type { Host } from './host';
import { readJson, StudioError, writeAtomic } from './util';

export const SCHEMA = 1;
export interface Config {
  schema: number;
  settings: Settings;
  providers: Omit<Provider, 'hasKey'>[];
  projects: Project[];
  grants: Grant[];
  mcp: McpServer[];
  accounts: Record<string, string>;
  /** Hors de « settings » : seul un geste dans l'interface peut le changer. */
  access: Access;
}

export const DEFAULTS: Config = {
  schema: SCHEMA,
  settings: {
    appName: 'Agent MKDD', theme: 'auto', reduceMotion: false, userName: '', school: '',
    model: { providerId: 'arena', model: 'arena-auto' }, team: true, maxSteps: 80,
    budget: { taskUsd: 2, monthUsd: 20, taskTokens: 2_000_000 },
    voice: { engine: 'windows', lang: 'fr-FR', model: 'whisper-1' }, onboarded: false,
  },
  providers: [
    { id: 'arena', name: 'Arena', kind: 'openai', baseUrl: 'https://api.arena.ai/v1', builtin: true, models: [{ id: 'arena-auto', name: 'Arena Auto' }] },
    { id: 'openrouter', name: 'OpenRouter', kind: 'openai', baseUrl: 'https://openrouter.ai/api/v1', builtin: true, models: [{ id: 'openrouter/auto', name: 'OpenRouter Auto' }] },
  ],
  projects: [], grants: [], mcp: [], accounts: {}, access: { mode: 'ask', folders: [] },
};

/** Ancien nom par défaut de l'application. Un nom choisi par l'utilisateur n'est jamais touché. */
export const renamed = (n: string) => (n.trim() === 'Agent Studio' ? DEFAULTS.settings.appName : n);

/** Données de l'utilisateur, hors du dossier d'installation : une mise à jour n'y touche jamais. */
export class Store {
  config: Config = structuredClone(DEFAULTS);
  private sessions = new Map<string, Session>();
  private saving: Promise<unknown> = Promise.resolve();
  private timers = new Map<string, NodeJS.Timeout>();
  constructor(readonly dir: string) {}
  p = (...a: string[]) => path.join(this.dir, ...a);

  async load() {
    await fs.mkdir(this.p('sessions'), { recursive: true });
    let c: Partial<Config> | undefined;
    try { c = await readJson<Config>(this.p('config.json')); }
    catch {
      // Fichier illisible : on le met de côté et on repart de la dernière copie saine.
      await fs.rename(this.p('config.json'), this.p(`config.illisible-${Date.now()}.json`)).catch(() => {});
      c = await readJson<Config>(this.p('config.bak.json')).catch(() => undefined);
    }
    if (!c) return;
    if ((c.schema ?? 0) > SCHEMA) throw new StudioError('schema', 'Vos données proviennent d’une version plus récente de l’application.', 'Installez la dernière version pour les ouvrir.');
    const d = structuredClone(DEFAULTS);
    this.config = {
      ...d, ...c, schema: SCHEMA,
      access: { mode: ['partial', 'full'].includes(c.access?.mode as string) ? c.access!.mode : 'ask', folders: Array.isArray(c.access?.folders) ? c.access.folders : [] },
      settings: { ...d.settings, ...c.settings, budget: { ...d.settings.budget, ...c.settings?.budget }, voice: { ...d.settings.voice, ...c.settings?.voice } },
      providers: [...d.providers.map(b => ({ ...b, ...c.providers?.find(p => p.id === b.id), baseUrl: b.baseUrl })), ...(c.providers ?? []).filter(p => !d.providers.some(b => b.id === p.id))],
    };
    this.config.settings.appName = renamed(this.config.settings.appName);
    await writeAtomic(this.p('config.bak.json'), JSON.stringify(this.config, null, 1));
  }

  save() {
    const body = JSON.stringify(this.config, null, 1);
    return (this.saving = this.saving.catch(() => {}).then(() => writeAtomic(this.p('config.json'), body)));
  }

  async session(id: string): Promise<Session> {
    const hit = this.sessions.get(id); if (hit) return hit;
    if (!/^[a-z0-9]+$/i.test(id)) throw new StudioError('session', 'Discussion inconnue.');
    const s = await readJson<Session>(this.p('sessions', id + '.json'));
    if (!s) throw new StudioError('session', 'Cette discussion n’existe plus.');
    const again = this.sessions.get(id); if (again) return again;
    // Un arrêt brutal ne doit pas laisser d'étape « en cours » pour toujours.
    for (const it of s.items) {
      if (it.type === 'tool' && it.status === 'running') { it.status = 'error'; it.output = 'Interrompu.'; }
      if (it.type === 'assistant') it.streaming = false;
    }
    this.sessions.set(id, s); return s;
  }
  addSession(s: Session) { this.sessions.set(s.id, s); return this.flush(s); }
  /** Sauvegarde regroupée pendant une exécution. */
  touch(s: Session) {
    if (this.timers.has(s.id)) return;
    this.timers.set(s.id, setTimeout(() => { this.timers.delete(s.id); void this.flush(s).catch(() => {}); }, 700));
  }
  async flush(s: Session) {
    const t = this.timers.get(s.id); if (t) { clearTimeout(t); this.timers.delete(s.id); }
    if (!this.sessions.has(s.id)) return;
    await writeAtomic(this.p('sessions', s.id + '.json'), JSON.stringify(s));
    await this.index();
  }
  async flushAll() { await Promise.all([...this.sessions.values()].map(s => this.flush(s))); await this.saving.catch(() => {}); }
  meta = (s: Session): SessionMeta => ({ id: s.id, projectId: s.projectId, title: s.title, updatedAt: s.updatedAt, cost: s.usage.cost, tokens: s.usage.input + s.usage.output });

  private idx?: Map<string, SessionMeta>;
  private async index() {
    const idx = await this.loadIndex();
    for (const s of this.sessions.values()) idx.set(s.id, this.meta(s));
    const body = JSON.stringify([...idx.values()]);
    this.saving = this.saving.catch(() => {}).then(() => writeAtomic(this.p('sessions.json'), body));
  }
  private async loadIndex() {
    if (this.idx) return this.idx;
    const idx = new Map<string, SessionMeta>();
    for (const m of (await readJson<SessionMeta[]>(this.p('sessions.json')).catch(() => [])) ?? []) idx.set(m.id, m);
    const onDisk = new Set((await fs.readdir(this.p('sessions'))).filter(f => f.endsWith('.json')).map(f => f.slice(0, -5)));
    for (const id of idx.keys()) if (!onDisk.has(id)) idx.delete(id);
    for (const id of onDisk) if (!idx.has(id)) {
      const s = await readJson<Session>(this.p('sessions', id + '.json')).catch(() => undefined);
      if (s) idx.set(id, this.meta(s));
    }
    return (this.idx ??= idx);
  }
  /** Relit le disque après une restauration. */
  async reload() { for (const t of this.timers.values()) clearTimeout(t); this.timers.clear(); this.sessions.clear(); this.idx = undefined; await fs.rm(this.p('sessions.json'), { force: true }); const l = await this.loadIndex(); await writeAtomic(this.p('sessions.json'), JSON.stringify([...l.values()])); }
  async listSessions() { return [...(await this.loadIndex()).values()].sort((a, b) => b.updatedAt - a.updatedAt); }
  async removeSession(id: string) {
    const s = await this.session(id);
    const t = this.timers.get(s.id); if (t) { clearTimeout(t); this.timers.delete(s.id); }
    this.sessions.delete(id); (await this.loadIndex()).delete(id);
    await fs.rm(this.p('sessions', id + '.json'), { force: true }); await this.index();
  }

  // ── Consommation ──
  async addUsage(u: Usage & { ts: number; model: string; provider: string; sessionId: string }) { await fs.appendFile(this.p('usage.jsonl'), JSON.stringify(u) + '\n'); }
  async usage(): Promise<(Usage & { ts: number; model: string; provider: string; sessionId: string })[]> { return readLines(this.p('usage.jsonl')); }
  async monthCost() {
    const d = new Date(); const from = new Date(d.getFullYear(), d.getMonth(), 1).getTime();
    return (await this.usage()).reduce((n, u) => n + (u.ts >= from ? u.cost : 0), 0);
  }
}

export async function readLines<T>(file: string): Promise<T[]> {
  const raw = await fs.readFile(file, 'utf8').catch(() => '');
  const out: T[] = [];
  for (const l of raw.split('\n')) if (l) try { out.push(JSON.parse(l)); } catch { /* ligne tronquée par un arrêt brutal */ }
  return out;
}

/** Coffre à clés. Les valeurs déchiffrées ne quittent jamais le processus principal. */
export class Vault {
  private data: Record<string, string> = {};
  private plain = new Map<string, string>();
  constructor(private file: string, private host: Host) {}
  async load() { this.data = (await readJson<Record<string, string>>(this.file).catch(() => undefined)) ?? {}; for (const k of Object.keys(this.data)) this.get(k); }
  has = (k: string) => k in this.data;
  get(k: string): string | undefined {
    if (this.plain.has(k)) return this.plain.get(k);
    if (!this.data[k]) return undefined;
    try { const v = this.host.decrypt(Buffer.from(this.data[k], 'base64')); this.plain.set(k, v); return v; }
    catch { return undefined; }
  }
  async set(k: string, v: string) {
    if (!this.host.canEncrypt()) throw new StudioError('vault', 'Le chiffrement de Windows n’est pas disponible : la clé n’a pas été enregistrée.', 'Ouvrez une session Windows normale, puis réessayez.');
    const next = { ...this.data, [k]: this.host.encrypt(v).toString('base64') };
    await writeAtomic(this.file, JSON.stringify(next)); this.data = next; this.plain.set(k, v);
  }
  async delete(k: string) { const next = { ...this.data }; delete next[k]; await writeAtomic(this.file, JSON.stringify(next)); this.data = next; this.plain.delete(k); }
  /** Masque toute clé connue, et ce qui ressemble à une clé. */
  redact = (s: string) => {
    for (const v of this.plain.values()) if (v.length >= 6) s = s.split(v).join('•••');
    return s.replace(/\b(sk-[\w-]{12,}|sk_[\w-]{12,}|gh[pousr]_\w{20,}|github_pat_\w{20,}|sbp_\w{20,}|(?:gsk|hf|fw)_\w{16,}|tgp_v1_[\w-]{16,}|(?:nvapi|xai|pplx|csk)-[\w-]{16,}|AQ\.[\w-]{16,}|AIza[\w-]{30,}|eyJ[\w-]{20,}\.[\w-]{10,}\.[\w-]{10,})/g, '•••')
      .replace(/(authorization\s*[:=]\s*(?:bearer\s+)?)[^\s"']+/gi, '$1•••');
  };
}

export class Journal {
  private q: Promise<unknown> = Promise.resolve();
  constructor(private file: string, private redact: (s: string) => string) {}
  add(e: Omit<JournalEntry, 'ts'>) {
    const line = JSON.stringify({ ts: Date.now(), ...e, text: this.redact(e.text).slice(0, 1000) }) + '\n';
    this.q = this.q.catch(() => {}).then(() => fs.appendFile(this.file, line));
    return this.q;
  }
  async list(limit = 500) { await this.q.catch(() => {}); return (await readLines<JournalEntry>(this.file)).slice(-limit).reverse(); }
}
