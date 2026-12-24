import { seal, unseal } from './transfer';
import { EventEmitter } from 'node:events';
import { existsSync, promises as fs } from 'node:fs';
import path from 'node:path';
import type { AccessMode, Attachment, BankItem, ConnectorState, Decision, Events, FileNode, McpServer, ModelRef, PlanTask, Project, Provider, Question, Session, Settings } from '../shared/types';
import { cleanKey, detectKey, SERVICES } from '../shared/services';
import { Agent } from './agent';
import { Checkpoints } from './checkpoints';
import { GitHub } from './connectors/github';
import { Mcp } from './connectors/mcp';
import { Supabase } from './connectors/supabase';
import { Vercel } from './connectors/vercel';
import { Backup } from './backup';
import { Bank } from './bank';
import { LibraryStore } from './library';
import { Retouch, type TouchInput } from './docs/retouch';
import { Documents } from './docs/manager';
import { pdfText } from './docs/pdf';
import type { Host } from './host';
import { officeText } from './office';
import { Permissions } from './permissions';
import { Preview } from './preview';
import { Llm } from './providers';
import { Processes, Terminals } from './shell';
import { Journal, Store, Vault } from './store';
import { resolveIn } from './tools';
import { clip, IGNORED, inside, looksBinary, readJson, realish, StudioError, uid, writeAtomic } from './util';
import { Speech } from './speech';
import { notices } from './notices';

export class Studio {
  private bus = new EventEmitter();
  store: Store; vault: Vault; journal: Journal; permissions: Permissions; checkpoints: Checkpoints; llm: Llm; agent: Agent; docs: Documents; retouch: Retouch; bank: Bank; backup: Backup; library: LibraryStore;
  processes = new Processes((e, d) => this.emit(e, d)); terminals = new Terminals((e, d) => this.emit(e, d));
  preview = new Preview(id => this.touched(id)); mcp: Mcp; github: GitHub; vercel: Vercel; supabase: Supabase; speech: Speech;
  private questions = new Map<string, { q: Question; done: (a: string) => void }>();

  constructor(readonly host: Host, readonly dir: string) {
    this.store = new Store(dir); this.vault = new Vault(path.join(dir, 'secrets.json'), host);
    this.journal = new Journal(path.join(dir, 'journal.jsonl'), s => this.vault.redact(s));
    this.permissions = new Permissions(this.store, this.journal, (e, d) => this.emit(e, d), { hold: id => this.agent.hold(id), wait: (id, on) => this.agent.waiting(id, on) });
    this.checkpoints = new Checkpoints(path.join(dir, 'sauvegardes'), id => this.emit('changes', { sessionId: id }));
    this.llm = new Llm(host.fetch); this.docs = new Documents(path.join(dir, 'documents'), host, () => this.store.config.settings, m => this.emit('document', m)); this.retouch = new Retouch(this); this.bank = new Bank(this); this.backup = new Backup(this); this.library = new LibraryStore(this);
    this.mcp = new Mcp(host, k => this.vault.get(k), s => this.emit('mcp', s)); const tok = (k: string) => () => { const t = this.vault.get(`conn:${k}`); if (!t) throw new StudioError('connector', 'Service non connecté.', 'Connectez-le dans Réglages › Connecteurs.'); return t; };
    this.github = new GitHub(host, tok('github')); this.vercel = new Vercel(host, tok('vercel')); this.supabase = new Supabase(host, tok('supabase')); this.agent = new Agent(this);
    this.speech = new Speech(path.join(dir, 'modeles-voix'), host, e => this.emit('speech', e), { settings: () => this.store.config.settings, providers: () => this.providers(), key: id => this.vault.get(`key:${id}`) });
  }
  emit<K extends keyof Events>(k: K, d: Events[K]) { this.bus.emit('*', k, d); }
  onAny(cb: (k: keyof Events, d: any) => void) { this.bus.on('*', cb); return () => { this.bus.off('*', cb); }; }

  async init() {
    await this.store.load(); await this.vault.load(); await this.checkpoints.load(); notices(this);
    if (!this.store.config.projects.length) { const dir = path.join(this.host.documentsDir, 'Agent Studio', 'Espace personnel'); await fs.mkdir(dir, { recursive: true }); this.store.config.projects.push({ id: uid('j'), name: 'Espace personnel', path: dir, instructions: '', memory: [], createdAt: Date.now(), openedAt: Date.now() }); await this.store.save(); }
    // Des discussions existent déjà : cette personne est configurée, même si ses réglages ont dû être recréés. On ne lui redemande rien.
    if (!this.store.config.settings.onboarded && (await this.store.listSessions()).length) { this.store.config.settings.onboarded = true; await this.store.save(); }
    for (const s of this.store.config.mcp) if (s.enabled) void this.mcp.connect(s);
  }
  async dispose() { this.agent.stop(); this.speech.cancel(); this.speech.cancelInstall(); this.processes.stopAll(); this.terminals.closeAll(); this.preview.stopAll(); await Promise.all([this.mcp.closeAll().catch(() => {}), this.store.flushAll().catch(() => {})]); }

  project(id: string): Project { const p = this.store.config.projects.find(x => x.id === id); if (!p) throw new StudioError('project', 'Projet introuvable.'); if (!existsSync(p.path)) throw new StudioError('project', `Le dossier du projet « ${p.name} » n’existe plus.`, p.path); return p; }
  model(ref: ModelRef) {
    const provider = this.store.config.providers.find(p => p.id === ref.providerId); if (!provider) throw new StudioError('no_key', 'Aucun modèle sélectionné.', 'Choisissez un modèle dans la barre du haut.');
    const key = this.vault.get(`key:${provider.id}`); if (!key && !/^http:\/\/(localhost|127\.0\.0\.1)/.test(provider.baseUrl)) throw new StudioError('no_key', this.vault.has(`key:${provider.id}`) ? `La clé ${provider.name} ne peut plus être déchiffrée.` : `Ajoutez votre clé ${provider.name} pour commencer.`, 'Réglages › Modèles : collez votre clé, puis testez la connexion.');
    return { provider, key: key ?? '', info: provider.models.find(m => m.id === ref.model) };
  }
  setPlan(s: Session, plan: PlanTask[]) { s.plan = plan; this.emit('plan', { sessionId: s.id, plan }); this.store.touch(s); }
  touched(projectId: string) { this.emit('files', { projectId }); this.preview.poke(projectId); }
  ask(sessionId: string, question: string, options: string[], signal: AbortSignal) {
    return new Promise<string>((res, rej) => { const q = { id: uid(), sessionId, question, options }; this.agent.waiting(sessionId, true); const end = () => { this.agent.waiting(sessionId, false); signal.removeEventListener('abort', stop); this.questions.delete(q.id); this.emit('questionDone', { id: q.id }); }; const stop = () => { end(); rej(new StudioError('aborted', 'Arrêté.')); }; signal.addEventListener('abort', stop, { once: true }); this.questions.set(q.id, { q, done: a => { end(); res(a); } }); this.emit('question', q); });
  }
  providers(): Provider[] { return this.store.config.providers.map(p => ({ ...p, hasKey: this.vault.has(`key:${p.id}`) })); }
  connectors(): ConnectorState[] { return (['github', 'vercel', 'supabase'] as const).map(id => ({ id, connected: this.vault.has(`conn:${id}`), account: this.store.config.accounts[id] })); }
  async folderFor(p: string) { const r = await realish(p); if (r === path.parse(r).root) throw new StudioError('project', 'Choisissez un dossier précis, pas un disque entier.'); return r; }
}

/** Actions offertes à l'interface. Aucune clé n'est jamais renvoyée. */
export function createApi(s: Studio) {
  const save = () => s.store.save(), cfg = () => s.store.config, rootOf = async (id: string) => realish(s.project(id).path);
  const inProject = async (id: string, p: string) => { const r = await resolveIn(await rootOf(id), p); if (!r.isIn) throw new StudioError('file', 'Ce fichier est en dehors du projet.'); return r; };
  const userCtx = (sessionId: string | undefined, projectId: string) => ({ sessionId: sessionId || `utilisateur-${projectId}`, projectId, runId: 'utilisateur' });
  const docRoot = async (id: string) => rootOf((await s.docs.meta(id)).projectId);
  type KeyInput = { key: string; service?: string; name?: string; baseUrl?: string; kind?: 'openai' | 'anthropic'; model?: string };
  /** Une clé ne part que vers le service reconnu avec certitude, ou vers celui que l'utilisateur a désigné. */
  const target = (x: KeyInput) => {
    const key = cleanKey(x.key ?? ''), d = detectKey(key); if (/\s/.test(key)) throw new StudioError('key_refused', 'La clé contient un espace ou un retour à la ligne.', 'Copiez-la de nouveau, en entier.');
    if (d.foreign) throw new StudioError('foreign', `Ceci est un jeton ${d.foreign}, pas une clé d’IA.`, ['GitHub', 'Supabase'].includes(d.foreign) ? 'Ajoutez-le dans Réglages › Connecteurs.' : undefined);
    if (x.baseUrl?.trim()) {
      let u: URL; try { u = new URL(x.baseUrl.trim()); } catch { throw new StudioError('provider', 'Adresse de l’API invalide.', 'Exemple : https://api.exemple.com/v1'); } const local = ['localhost', '127.0.0.1'].includes(u.hostname);
      if (u.protocol !== 'https:' && !(u.protocol === 'http:' && local)) throw new StudioError('provider', 'L’adresse doit commencer par https://.', 'Sans cela, votre clé circulerait en clair.'); if (!key && !local) throw new StudioError('no_key', 'Collez d’abord votre clé.');
      const base = u.href.replace(/\/+$/, '').replace(/\/(chat\/completions|messages|models)$/, ''); return { key, service: undefined, prov: { id: 'essai ' + base, name: x.name?.trim() || u.hostname.replace(/^(api|www)\./, ''), kind: x.kind === 'anthropic' ? 'anthropic' as const : 'openai' as const, baseUrl: base, models: [] } };
    }
    if (!key) throw new StudioError('no_key', 'Collez d’abord votre clé.'); const service = x.service ? SERVICES.find(z => z.id === x.service) : d.service;
    if (!service) throw new StudioError('unknown_key', 'Je ne reconnais pas ce service avec certitude.', 'Choisissez-le dans la liste, ou indiquez son adresse. Votre clé n’a été envoyée nulle part.');
    const own = cfg().providers.find(p => p.builtin && p.id === service.id); return { key, service, prov: { id: 'essai ' + service.id, name: x.name?.trim() || service.name, kind: service.kind, baseUrl: own?.baseUrl ?? service.baseUrl, models: [] } };
  };
  /** Un message d'erreur ne recopie jamais la clé testée. */
  const guarded = async <T>(key: string, f: () => Promise<T>) => { try { return await f(); } catch (e) { if (e instanceof StudioError && key.length > 5) { e.message = e.message.split(key).join('•••'); e.hint = e.hint?.split(key).join('•••'); } throw e; } };
  return {
    'app.state': async () => ({ version: s.host.version, settings: cfg().settings, providers: s.providers(), projects: cfg().projects, sessions: await s.store.listSessions(), running: s.agent.running(), pauses: s.agent.pauses(), access: cfg().access, permissions: s.permissions.list(), questions: [...(s as any).questions.values()].map((x: any) => x.q as Question), connectors: s.connectors(), mcp: cfg().mcp, mcpStates: s.mcp.list(), encryption: s.host.canEncrypt(), windows: process.platform === 'win32', phone: !!s.host.phone }),
    'settings.set': async (p: Partial<Settings>) => {
      const cur = cfg().settings, next = { ...cur, ...p, budget: { ...cur.budget, ...p.budget }, voice: { ...cur.voice, ...p.voice } };
      for (const k of ['taskUsd', 'monthUsd', 'taskTokens'] as const) if (!(next.budget[k] >= 0)) next.budget[k] = 0; next.maxSteps = Math.min(400, Math.max(5, Math.round(next.maxSteps) || 80));
      if (next.logo && !/^data:image\/(png|jpeg|webp|gif);base64,/.test(next.logo)) throw new StudioError('logo', 'Format de logo non pris en charge.', 'Utilisez une image PNG ou JPG.'); if (next.logo && next.logo.length > 3_000_000) throw new StudioError('logo', 'Logo trop lourd (2 Mo au maximum).');
      cfg().settings = next; await save(); return next;
    },
    // ── Transfert vers un téléphone ──
    /** Paquet chiffré à montrer en QR. Les clés n'en sortent jamais en clair. */
    'transfer.make': async (o: { connectors?: boolean } = {}) => {
      const services = cfg().providers.flatMap(p => { const key = s.vault.get(`key:${p.id}`); return key && !/^http:\/\/(localhost|127\.0\.0\.1)/.test(p.baseUrl) ? [{ id: p.id, name: p.name, kind: p.kind, baseUrl: p.baseUrl, service: p.service, builtin: p.builtin, key, model: cfg().settings.model.providerId === p.id ? cfg().settings.model.model : p.models[0]?.id }] : []; });
      if (!services.length) throw new StudioError('no_key', 'Aucune clé à transférer.', cfg().providers.some(p => s.vault.get(`key:${p.id}`)) ? 'Vos API tournent sur cet ordinateur : un téléphone ne peut pas les joindre.' : 'Ajoutez d’abord une API.');
      const tokens = o.connectors ? s.connectors().flatMap(c => { const t = s.vault.get(`conn:${c.id}`); return t ? [{ id: c.id, token: t, account: c.account }] : []; }) : [];
      const r = await seal({ services, tokens, model: cfg().settings.model }); void s.journal.add({ kind: 'transfert', text: `Clés préparées pour un téléphone : ${[...services.map(x => x.name), ...tokens.map(x => x.id)].join(', ')}`, result: 'info' });
      return { ...r, names: [...services.map(x => x.name), ...tokens.map(x => ({ github: 'GitHub', vercel: 'Vercel', supabase: 'Supabase' })[x.id])] };
    },
    'transfer.take': async (parts: string[], code: string) => {
      const x = await unseal(parts, code), names: string[] = [], ids: string[] = [], known = new Map<string, string>();
      for (const v of x.services) {
        let u: URL; try { u = new URL(v.baseUrl); } catch { continue; } if (u.protocol !== 'https:' || !v.key || /\s/.test(v.key)) continue;
        let p: (typeof s.store.config.providers)[number] | undefined = cfg().providers.find(q => (v.builtin && q.builtin && q.id === v.id) || (q.baseUrl === v.baseUrl && s.vault.get(`key:${q.id}`) === v.key)) ?? cfg().providers.find(q => q.baseUrl === v.baseUrl && !s.vault.has(`key:${q.id}`));
        if (!p) { p = { id: uid('api'), name: String(v.name).slice(0, 60), kind: v.kind === 'anthropic' ? 'anthropic' : 'openai', baseUrl: v.baseUrl, service: v.service, models: v.model ? [{ id: v.model }] : [], }; cfg().providers.push(p); }
        await s.vault.set(`key:${p.id}`, v.key); known.set(v.id, p.id); ids.push(p.id); names.push(p.name);
      }
      for (const t of x.tokens ?? []) if (['github', 'vercel', 'supabase'].includes(t.id) && t.token) { await s.vault.set(`conn:${t.id}`, t.token); if (t.account) cfg().accounts[t.id] = t.account; names.push({ github: 'GitHub', vercel: 'Vercel', supabase: 'Supabase' }[t.id]); }
      if (!names.length) throw new StudioError('transfer', 'Ce QR ne contient aucune clé utilisable.');
      const m = known.get(x.model?.providerId); if (m && !s.vault.has(`key:${cfg().settings.model.providerId}`) || m === cfg().settings.model.providerId) cfg().settings.model = { providerId: m!, model: x.model.model };
      await save(); void s.journal.add({ kind: 'transfert', text: `Clés reçues de l’ordinateur : ${names.join(', ')}`, result: 'ok' });
      return { names, ids, providers: s.providers(), connectors: s.connectors(), settings: cfg().settings };
    },
    // ── Modèles ──
    'provider.connect': async (id: string, key: string | undefined, model?: string) => {
      const p = cfg().providers.find(x => x.id === id); if (!p) throw new StudioError('provider', 'Service inconnu.'); const k = (key ?? '').trim().replace(/^Bearer\s+/i, '') || s.vault.get(`key:${id}`) || ''; if (!k && !/^http:\/\/(localhost|127\.0\.0\.1)/.test(p.baseUrl)) throw new StudioError('no_key', 'Collez d’abord votre clé.');
      if (/\s/.test(k)) throw new StudioError('key_refused', 'La clé contient un espace ou un retour à la ligne.', 'Copiez-la de nouveau, en entier.');
      const d = key?.trim() && p.builtin ? detectKey(k) : {}; if (d.foreign || (d.service && d.service.id !== p.id)) throw new StudioError('foreign', d.foreign ? `Ceci est un jeton ${d.foreign}, pas une clé ${p.name}.` : `Ceci est une clé ${d.service!.name}, pas une clé ${p.name}.`, d.service ? 'Utilisez « Ajouter une API ». Votre clé n’a pas été envoyée.' : 'Votre clé n’a pas été envoyée.');
      const m = model || (cfg().settings.model.providerId === id ? cfg().settings.model.model : p.models[0]?.id) || ''; const r = await s.llm.test(p, k, m); if (k) await s.vault.set(`key:${id}`, k);
      const keep = p.builtin ? p.models.filter(x => /auto$/.test(x.id)) : []; const by = new Map([...keep, ...r.models].map(x => [x.id, { ...keep.find(y => y.id === x.id), ...Object.fromEntries(Object.entries(x).filter(([, v]) => v !== undefined)) } as typeof x])); if (by.size) p.models = [...by.values()]; p.testedAt = Date.now(); await save(); void s.journal.add({ kind: 'connexion', text: `${p.name} : connexion réussie`, result: 'ok' });
      return { providers: s.providers(), note: r.note, count: r.models.length };
    },
    /** Teste une clé sans rien enregistrer. */
    'provider.probe': async (x: KeyInput) => { const { prov, key } = target(x), r = await guarded(key, () => s.llm.test(prov, key, x.model?.trim() || '')); return { name: prov.name, count: r.models.length, note: r.note, model: r.model }; },
    /** Ajoute une API à partir de sa seule clé : service reconnu, modèles chargés, clé chiffrée. */
    'provider.addKey': async (x: KeyInput) => {
      const { prov, key, service } = target(x), same = cfg().providers.find(p => p.baseUrl === prov.baseUrl && s.vault.get(`key:${p.id}`) === key && key); if (same) throw new StudioError('provider', `Cette clé est déjà enregistrée sous le nom « ${same.name} ».`);
      const r = await guarded(key, () => s.llm.test(prov, key, x.model?.trim() || ''));
      // Arena et OpenRouter existent déjà : on remplit leur fiche si elle est vide, sans jamais remplacer une clé.
      const slot = cfg().providers.find(p => p.builtin && p.id === service?.id && !s.vault.has(`key:${p.id}`)), id = slot?.id ?? uid('api'); if (key) await s.vault.set(`key:${id}`, key);
      const list = r.models.some(m => m.id === r.model) ? r.models : [{ id: r.model }, ...r.models];
      if (slot) { const keep = slot.models.filter(m => /auto$/.test(m.id)); slot.models = [...keep.map(m => ({ ...list.find(y => y.id === m.id), ...m })), ...list.filter(m => !keep.some(y => y.id === m.id))]; slot.testedAt = Date.now(); if (x.name?.trim()) slot.name = x.name.trim(); }
      else { let name = prov.name, n = 2; while (cfg().providers.some(p => p.name.toLowerCase() === name.toLowerCase())) name = `${prov.name} ${n++}`; cfg().providers.push({ ...prov, id, name, service: service?.id, models: list, testedAt: Date.now() }); }
      await save(); const name = cfg().providers.find(p => p.id === id)!.name; void s.journal.add({ kind: 'connexion', text: `${name} : API ajoutée`, result: 'ok' });
      return { providers: s.providers(), id, name, count: list.length, note: r.note, model: r.model };
    },
    'provider.rename': async (id: string, name: string) => { const p = cfg().providers.find(x => x.id === id); if (p && name.trim()) { p.name = name.trim().slice(0, 60); await save(); } return s.providers(); },
    'provider.add': async (p: { name: string; kind: 'openai' | 'anthropic'; baseUrl: string; key: string; model?: string }) => {
      let u: URL; try { u = new URL(p.baseUrl.trim()); } catch { throw new StudioError('provider', 'Adresse de l’API invalide.', 'Exemple : https://api.exemple.com/v1'); } if (u.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(u.hostname)) throw new StudioError('provider', 'L’adresse doit commencer par https://.', 'Sans cela, votre clé circulerait en clair.');
      const prov = { id: uid('api'), name: p.name.trim() || u.hostname, kind: p.kind, baseUrl: u.href.replace(/\/+$/, ''), models: p.model ? [{ id: p.model.trim() }] : [] }; const key = p.key.trim(); const r = await s.llm.test(prov, key, p.model?.trim() || ''); if (key) await s.vault.set(`key:${prov.id}`, key);
      if (r.models.length) prov.models = r.models; cfg().providers.push({ ...prov, testedAt: Date.now() }); await save(); return { providers: s.providers(), id: prov.id, note: r.note };
    },
    'provider.remove': async (id: string) => { const p = cfg().providers.find(x => x.id === id); if (!p) return s.providers(); await s.vault.delete(`key:${id}`); if (!p.builtin) cfg().providers = cfg().providers.filter(x => x.id !== id); else p.testedAt = undefined; if (cfg().settings.model.providerId === id && !p.builtin) cfg().settings.model = { providerId: 'arena', model: 'arena-auto' }; if (cfg().settings.reviewModel?.providerId === id) cfg().settings.reviewModel = undefined; await save(); return s.providers(); },
    'model.price': async (id: string, model: string, inPrice: number | undefined, outPrice: number | undefined) => { const m = cfg().providers.find(x => x.id === id)?.models.find(x => x.id === model); if (m) { m.inPrice = inPrice; m.outPrice = outPrice; await save(); } return s.providers(); },
    'usage.stats': async () => { const u = await s.store.usage(), day = new Date(); day.setHours(0, 0, 0, 0); const byModel: Record<string, { cost: number; tokens: number; unpriced: number }> = {}, days: Record<string, number> = {}; for (const x of u) { const m = (byModel[x.model] ??= { cost: 0, tokens: 0, unpriced: 0 }); m.cost += x.cost; m.tokens += x.input + x.output; m.unpriced += x.unpriced; const d = new Date(x.ts).toLocaleDateString('sv'); days[d] = (days[d] ?? 0) + x.input + x.output; } return { today: u.filter(x => x.ts >= day.getTime()).reduce((n, x) => n + x.cost, 0), month: await s.store.monthCost(), total: u.reduce((n, x) => n + x.cost, 0), tokens: u.reduce((n, x) => n + x.input + x.output, 0), unpriced: u.reduce((n, x) => n + x.unpriced, 0), byModel, days }; },
    // ── Projets ──
    'project.create': async (name: string, folder?: string) => { const n = name.trim().replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ').trim() || 'Nouveau projet'; const dir = folder ? await s.folderFor(folder) : path.join(s.host.documentsDir, 'Agent Studio', n); const same = cfg().projects.find(p => path.resolve(p.path) === path.resolve(dir)); if (same) return same; await fs.mkdir(dir, { recursive: true }); const p: Project = { id: uid('j'), name: n, path: dir, instructions: '', memory: [], createdAt: Date.now(), openedAt: Date.now() }; cfg().projects.push(p); await save(); return p; },
    'project.pickFolder': () => s.host.pickFolder(),
    'project.update': async (id: string, x: Partial<Pick<Project, 'name' | 'instructions' | 'memory' | 'openedAt'>>) => { const p = cfg().projects.find(q => q.id === id); if (!p) throw new StudioError('project', 'Projet introuvable.'); for (const k of ['name', 'instructions', 'memory', 'openedAt'] as const) if (x[k] !== undefined) (p as any)[k] = x[k]; await save(); return p; },
    /** Retire le projet de la liste ; ses fichiers restent sur le disque. */
    'project.remove': async (id: string) => { s.preview.stop(id); cfg().projects = cfg().projects.filter(p => p.id !== id); cfg().grants = cfg().grants.filter(g => g.projectId !== id); await save(); return cfg().projects; },
    // ── Discussions ──
    'session.create': async (projectId: string) => { s.project(projectId); const x: Session = { id: uid('s'), projectId, title: 'Nouvelle discussion', createdAt: Date.now(), updatedAt: Date.now(), items: [], llm: [], plan: [], usage: { input: 0, output: 0, cost: 0, unpriced: 0 } }; await s.store.addSession(x); return s.store.meta(x); },
    'session.get': async (id: string) => { const { llm: _, ...x } = await s.store.session(id); return x; },
    'session.rename': async (id: string, title: string) => { const x = await s.store.session(id); x.title = title.trim().slice(0, 100) || x.title; await s.store.flush(x); return s.store.meta(x); },
    'session.remove': async (id: string) => { s.agent.stop(id); for (let i = 0; i < 50 && s.agent.running().includes(id); i++) await new Promise(r => setTimeout(r, 50)); await s.store.removeSession(id); },
    'agent.send': async (id: string, text: string, attachments: Attachment[] = []) => { if (!text.trim() && !attachments.length) throw new StudioError('empty', 'Écrivez un message.'); s.model(cfg().settings.model); if (s.agent.running().includes(id)) throw new StudioError('busy', 'Une tâche est déjà en cours dans cette discussion.'); void s.agent.start(id, text, attachments).catch(e => console.error('[agent]', s.vault.redact(String(e?.stack ?? e)))); },
    'agent.stop': async (id?: string) => { s.agent.stop(id); }, 'agent.pause': async (id: string) => s.agent.pause(id), 'agent.resume': async (id: string, text = '', attachments: Attachment[] = []) => { await s.agent.resume(id, text, attachments); },
    'permission.answer': async (id: string, d: Decision) => { s.permissions.answer(id, d); },
    'question.answer': async (id: string, a: string) => { (s as any).questions.get(id)?.done(a); },
    'attachment.read': async (name: string, base64: string): Promise<Attachment> => {
      const b = Buffer.from(base64, 'base64'), ext = path.extname(name).toLowerCase(), out = (t: string, x: Partial<Attachment> = {}): Attachment => ({ name, kind: 'text', mime: 'text/plain', data: clip(t, 80_000), ...x });
      if (ext === '.pdf') { const t = await pdfText(b).catch(() => { throw new StudioError('file', `« ${name} » est illisible ou protégé.`); }); return out(t, t.replace(/— Page \d+ —|\s/g, '').length < 40 ? { scanned: true } : {}); }
      const office = officeText(ext, b); if (office !== undefined) { if (!office.trim()) throw new StudioError('file', `« ${name} » ne contient aucun texte.`); return out(office); }
      if (looksBinary(b)) throw new StudioError('file', `« ${name} » ne peut pas être lu.`, 'Formats acceptés : images, audio, PDF, Word, Excel, PowerPoint, texte et code.'); return out(b.toString('utf8'));
    },
    // ── Autorisations et journal ──
    /** Niveau d'accès. Seule l'interface appelle ceci ; l'accès total exige une confirmation explicite. */
    'access.set': async (mode: AccessMode, folders?: string[], confirmed = false) => {
      if (!['ask', 'partial', 'full'].includes(mode)) throw new StudioError('access', 'Niveau d’accès inconnu.'); const cur = cfg().access;
      if (mode === 'full' && confirmed !== true) throw new StudioError('access', 'L’accès total doit être confirmé.');
      const list: string[] = []; for (const f of folders ?? cur.folders) { const r = await s.folderFor(f).catch(e => { if (folders) throw e; return f; }), low = r.toLowerCase(); if (folders && !cur.folders.includes(r) && (/^[a-z]:\\(windows|program files|program files \(x86\)|programdata)(\\|$)/i.test(r) || /^\/(etc|usr|bin|boot|sys|proc)?(\/|$)$/.test(low) || inside(r, s.dir) || inside(s.dir, r))) throw new StudioError('access', 'Ce dossier est trop large ou réservé au système.', 'Choisissez le dossier précis de votre travail.'); if (!list.includes(r)) list.push(r); }
      if (mode === 'partial' && !list.length) throw new StudioError('access', 'Choisissez au moins un dossier.');
      const same = cur.mode === mode && JSON.stringify(cur.folders) === JSON.stringify(list); cfg().access = { mode, folders: list }; await save(); s.emit('access', cfg().access); s.permissions.recheck();
      if (!same) void s.journal.add({ kind: 'accès', text: `Niveau d’accès : ${{ ask: 'Demander', partial: `Partiel (${list.join(', ')})`, full: 'Total' }[mode]}`, result: 'info' }); return cfg().access;
    },
    'access.pickFolder': () => s.host.pickFolder(),
    'grants.list': async () => cfg().grants, 'grants.revoke': async (id: string) => { await s.permissions.revoke(id); return cfg().grants; }, 'journal.list': async () => s.journal.list(),
    // ── Bibliothèque ──
    'library.list': () => s.library.list(), 'library.put': (token: string | null, name: string, base64: string, end: boolean) => s.library.put(token, name, base64, end), 'library.read': (id: string, at: number) => s.library.read(id, at),
    'library.joined': (id: string) => s.library.joined(id), 'library.show': (id: string, folder?: boolean) => s.library.show(id, folder), 'library.remove': (id: string) => s.library.remove(id),
    // ── Fichiers ──
    'files.list': async (projectId: string, dir: string): Promise<FileNode[]> => { const r = await inProject(projectId, dir || '.'); const out: FileNode[] = []; for (const e of await fs.readdir(r.abs, { withFileTypes: true })) { if (IGNORED.has(e.name) && e.name !== 'dist' && e.name !== 'build' && e.name !== 'out') continue; out.push({ name: e.name, path: (r.rel === '.' ? '' : r.rel + '/') + e.name, dir: e.isDirectory() }); } return out.sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name, 'fr', { numeric: true })).slice(0, 2000); },
    'files.read': async (projectId: string, p: string) => { const r = await inProject(projectId, p), st = await fs.stat(r.abs); if (st.size > 20_000_000) throw new StudioError('file', 'Fichier trop lourd pour être affiché.'); const b = await fs.readFile(r.abs), ext = path.extname(p).toLowerCase(), img = ({ '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml' } as any)[ext]; if (img) return { kind: 'image' as const, data: `data:${img};base64,${b.toString('base64')}` }; if (ext === '.pdf') return { kind: 'pdf' as const, data: b.toString('base64') }; if (looksBinary(b) || b.length > 2_000_000) return { kind: 'binary' as const, data: '' }; return { kind: 'text' as const, data: b.toString('utf8') }; },
    'files.write': async (projectId: string, p: string, content: string, sessionId?: string) => { const r = await inProject(projectId, p); await s.checkpoints.around(userCtx(sessionId, projectId), [r.abs], 'utilisateur', () => writeAtomic(r.abs, content)); s.touched(projectId); },
    'files.import': async (projectId: string, name: string, base64: string) => { const r = await inProject(projectId, path.basename(name)); if (existsSync(r.abs)) throw new StudioError('file', `« ${name} » existe déjà dans le projet.`); await writeAtomic(r.abs, Buffer.from(base64, 'base64')); s.touched(projectId); },
    'files.open': async (projectId: string, p: string) => { const r = await inProject(projectId, p); await s.host.openPath(r.abs); }, 'files.reveal': async (projectId: string, p: string) => { const r = await inProject(projectId, p); s.host.showInFolder(r.abs); },
    // ── Modifications ──
    'changes.list': async (sessionId: string) => s.checkpoints.list(sessionId), 'changes.view': (id: string) => s.checkpoints.contents(id),
    'changes.toggle': async (id: string, force = false) => { const c = s.checkpoints.get(id); await s.checkpoints.toggle(id, await rootOf(c.projectId), force); s.touched(c.projectId); void s.journal.add({ kind: 'annulation', projectId: c.projectId, sessionId: c.sessionId, text: `${c.undone ? 'Annulé' : 'Rétabli'} : ${c.path}`, result: 'ok' }); },
    'changes.undoAll': async (sessionId: string, runId: string | null) => { const x = await s.store.session(sessionId); const r = await s.checkpoints.undoRun(sessionId, runId, await rootOf(x.projectId)); s.touched(x.projectId); void s.journal.add({ kind: 'annulation', projectId: x.projectId, sessionId, text: `${r.undone} modification(s) annulée(s)`, result: 'ok' }); return r; },
    // ── Aperçu, processus, terminal ──
    'preview.start': async (projectId: string) => s.preview.start(projectId, await rootOf(projectId)), 'preview.external': async (url: string) => { if (!/^https?:\/\//.test(url)) throw new StudioError('url', 'Adresse invalide.'); await s.host.openExternal(url); },
    'proc.list': async (projectId: string) => [...s.processes.list.values()].filter(p => p.projectId === projectId).map(p => ({ ...s.processes.view(p), log: p.log })), 'proc.stop': async (id: string) => { s.processes.stop(id); },
    'term.open': async (projectId: string, cols: number, rows: number) => s.terminals.open(await rootOf(projectId), cols, rows), 'term.write': async (id: string, d: string) => { s.terminals.write(id, d); }, 'term.resize': async (id: string, c: number, r: number) => { s.terminals.resize(id, c, r); }, 'term.close': async (id: string) => { s.terminals.close(id); },
    // ── Documents ──
    'docs.list': (projectId: string) => s.docs.list(projectId), 'docs.get': async (id: string) => ({ meta: await s.docs.meta(id), sections: (await s.docs.spec(id)).sections.map(x => ({ id: x.id, title: x.title, level: x.level ?? 1 })) }),
    'docs.html': async (id: string, o: { version?: number; answers: boolean }) => s.docs.html(id, await docRoot(id), o), 'docs.compare': (id: string, a: number, b: number) => s.docs.compare(id, a, b),
    'docs.restore': async (id: string, n: number) => { const r = await s.docs.restore(id, n, await docRoot(id), 'Documents'); s.touched(r.meta.projectId); return r.meta; }, 'docs.remove': (id: string) => s.docs.remove(id),
    'docs.pdf': async (id: string, n: number, answers: boolean) => { const v = (await s.docs.meta(id)).versions.find(x => x.n === n), pdfs = (v?.files ?? []).filter(f => f.endsWith('.pdf')), f = answers ? pdfs[1] : pdfs[0]; if (!f || !existsSync(f)) throw new StudioError('doc', 'Ce PDF n’existe plus sur le disque.', 'Revenez à cette version pour le recréer.'); return (await fs.readFile(f)).toString('base64'); },
    'docs.openFile': async (id: string, f: string) => { if (!(await s.docs.meta(id)).versions.some(v => v.files.includes(f))) throw new StudioError('doc', 'Fichier inconnu.'); if (!existsSync(f)) throw new StudioError('doc', 'Ce fichier a été déplacé ou supprimé.'); await s.host.openPath(f); },
    'docs.touch': (o: TouchInput) => s.retouch.propose(o), 'docs.touchStop': async (id: string) => { s.retouch.stop(id); }, 'docs.touchKeep': (id: string) => s.retouch.accept(id), 'docs.touchDrop': async (id: string) => { s.retouch.drop(id); },
    'docs.revise': async (o: { docId: string; sections: string[] | null; remarks: string; selection?: string; sessionId?: string }) => { const m = await s.docs.meta(o.docId); s.model(cfg().settings.model); if (!o.remarks.trim()) throw new StudioError('empty', 'Écrivez vos remarques.'); let sid = o.sessionId ?? m.sessionId; const ok = sid && (await s.store.session(sid).then(x => x.projectId === m.projectId, () => false)); if (!ok) { const x: Session = { id: uid('s'), projectId: m.projectId, title: `Reprise : ${m.title}`, createdAt: Date.now(), updatedAt: Date.now(), items: [], llm: [], plan: [], usage: { input: 0, output: 0, cost: 0, unpriced: 0 } }; await s.store.addSession(x); s.emit('session', s.store.meta(x)); sid = x.id; } if (s.agent.running().includes(sid!)) throw new StudioError('busy', 'Une tâche est déjà en cours dans cette discussion.'); void s.agent.start(sid!, o.remarks, [], { doc: { id: o.docId, sections: o.sections, selection: o.selection } }).catch(e => console.error('[agent]', s.vault.redact(String(e?.stack ?? e)))); return sid!; },
    // ── Connecteurs ──
    'connector.connect': async (id: 'github' | 'vercel' | 'supabase', token: string) => { const t = token.trim(); if (!t) throw new StudioError('no_key', 'Collez d’abord votre jeton.'); const C = { github: GitHub, vercel: Vercel, supabase: Supabase }[id]; if (!C) throw new StudioError('connector', 'Service inconnu.'); const live = s[id] as any, probe = new C(s.host, () => t, live.base); cfg().accounts[id] = await probe.me(); await s.vault.set(`conn:${id}`, t); await save(); return s.connectors(); },
    'connector.disconnect': async (id: 'github' | 'vercel' | 'supabase') => { await s.vault.delete(`conn:${id}`); delete cfg().accounts[id]; await save(); return s.connectors(); },
    'mcp.save': async (m: Omit<McpServer, 'id' | 'envKeys'> & { id?: string; token?: string; env?: Record<string, string> }) => { if (!m.name.trim()) throw new StudioError('mcp', 'Donnez un nom à ce connecteur.'); const id = m.id ?? uid('m'); if (m.token) await s.vault.set(`mcp:${id}:token`, m.token); for (const [k, v] of Object.entries(m.env ?? {})) await s.vault.set(`mcp:${id}:env:${k}`, v); const x: McpServer = { id, name: m.name.trim(), transport: m.transport, command: m.command?.trim(), args: m.args, url: m.url?.trim(), enabled: true, envKeys: Object.keys(m.env ?? {}) }; cfg().mcp = [...cfg().mcp.filter(q => q.id !== id), x]; await save(); void s.journal.add({ kind: 'connecteur', text: `Connecteur MCP ajouté : ${x.name} (${x.transport === 'http' ? x.url : [x.command, ...(x.args ?? [])].join(' ')})`, result: 'info' }); const state = await s.mcp.connect(x); return { servers: cfg().mcp, state }; },
    'mcp.toggle': async (id: string, on: boolean) => { const x = cfg().mcp.find(q => q.id === id); if (!x) return cfg().mcp; x.enabled = on; await save(); if (on) await s.mcp.connect(x); else await s.mcp.disconnect(id); return cfg().mcp; },
    'mcp.remove': async (id: string) => { await s.mcp.disconnect(id); const x = cfg().mcp.find(q => q.id === id); for (const k of [`mcp:${id}:token`, ...(x?.envKeys ?? []).map(e => `mcp:${id}:env:${e}`)]) if (s.vault.has(k)) await s.vault.delete(k); cfg().mcp = cfg().mcp.filter(q => q.id !== id); await save(); return cfg().mcp; },
    // ── Voix ──
    'speech.state': () => s.speech.state(), 'speech.install': (id: 'base' | 'small') => s.speech.install(id), 'speech.cancelInstall': async () => s.speech.cancelInstall(), 'speech.remove': async (id: 'base' | 'small') => { await s.speech.remove(id); return s.speech.state(); },
    'speech.transcribe': (base64: string, lang: string) => s.speech.transcribe(base64, lang), 'speech.cancel': async () => s.speech.cancel(),
    // ── Micro, caméra, écran : seulement à la demande de l'utilisateur ──
    'media.status': async (k: 'microphone' | 'camera') => s.host.mediaStatus(k), 'media.settings': (k: 'microphone' | 'camera' | 'sound') => s.host.openMediaSettings(k),
    'capture.list': () => s.host.captureSources(), 'capture.take': async (id: string) => (await s.host.capture(id)).toString('base64'),
    // ── Données ──
    /** Sauvegarde complète, sans aucune clé. */
    // ── Banque de questions ──
    'bank.list': () => s.bank.list(), 'bank.save': (x: unknown) => s.bank.save(x), 'bank.remove': (ids: string[]) => s.bank.remove(ids), 'bank.undo': (l: BankItem[]) => s.bank.merge(l), 'bank.html': (id: string) => s.bank.html(id),
    'bank.offer': (docId: string) => s.bank.offer(docId), 'bank.fromDoc': (o: Parameters<Bank['fromDoc']>[0]) => s.bank.fromDoc(o), 'bank.insert': (o: Parameters<Bank['insert']>[0]) => s.bank.insert(o),
    // ── Sauvegarde ──
    'data.export': () => s.backup.save(), 'data.inspect': () => s.backup.inspect(), 'data.restore': (token: string, o: { settings: boolean }) => s.backup.restore(token, o), 'data.close': async () => { s.backup.close(); },
    /** Notification d'essai, demandée dans les réglages. */
    'notify.test': async () => { s.host.notify?.({ title: 'Travail terminé', body: 'Voici à quoi ressemblera la notification.' }, () => s.host.focusMain?.()); return !!s.host.notify; },
    'data.openFolder': async () => s.host.openPath(s.dir),
  };
}
export type Api = ReturnType<typeof createApi>;
export const internals = { inside, readJson };
