import { create } from 'zustand';
import type { Access, AccessMode, Attachment, BackupInfo, ConnectorState, Goto, Item, McpServer, McpState, PauseState, PermissionRequest, PlanTask, Project, Provider, Question, SessionMeta, Settings, UpdateState, Usage } from '../shared/types';
import { ApiError, call, MINI, PHONE, onEvent } from './bridge';

export type SpeechError = { message: string; hint?: string; code?: string };
export type Tab = 'plan' | 'files' | 'preview' | 'docs' | 'terminal' | 'history' | 'bank';
export type SettingsTab = 'models' | 'connectors' | 'look' | 'budget' | 'access' | 'voice' | 'comfort' | 'data';
export interface Toast { id: number; level: 'info' | 'error' | 'ok'; text: string; hint?: string; url?: string; act?: { label: string; run: () => void } }
export interface ProcView { id: string; projectId: string; command: string; running: boolean; url?: string; log: string }
const zero: Usage = { input: 0, output: 0, cost: 0, unpriced: 0 };

export interface State {
  ready: boolean; fatal?: string; /** Transfert des clés vers un téléphone. */ transfer: boolean; version: string; windows: boolean; encryption: boolean;
  settings: Settings; providers: Provider[]; projects: Project[]; sessions: SessionMeta[]; connectors: ConnectorState[]; mcp: McpServer[]; mcpStates: Record<string, McpState>;
  projectId: string; sessionId: string | null; items: Item[]; plan: PlanTask[]; usage: Usage; run: Usage;
  running: Record<string, string>; pauses: Record<string, PauseState>; clocks: Record<string, { t0: number; idle: number; since?: number }>; access: Access; askFull: boolean; permissions: PermissionRequest[]; questions: Question[];
  tab: Tab; panel: boolean; sidebar: boolean; settingsTab: SettingsTab | null; palette: boolean; projectDialog: 'new' | 'edit' | null; docId: string | null; file: string | null;
  filesTick: number; docsTick: number; bankTick: number; libTick: number; /** La bibliothèque remplace la discussion à l'écran. */ library: boolean; backup: BackupInfo | null; changesTick: number; procs: Record<string, ProcView>; toasts: Toast[]; update: UpdateState;
  draft: string; attachments: Attachment[]; dirtyFile: boolean;
  dictation: { phase: 'starting' | 'on' | 'finishing'; pending: number; silent: boolean; device: string; failed?: boolean } | null; /** Transcription en cours : secondes écoulées, estimées, maximum. */ speechWork: { s: number; of?: number; max: number } | null; audio: { state: 'record' | 'reading'; name: string } | { state: 'review'; name: string; pcm: Int16Array; /** Dictée gardée : le texte ira dans la zone de saisie. */ dictated?: boolean; error?: SpeechError } | null; speechSetup: boolean; speechDl: { id: 'base' | 'small'; done: number } | null; speechTick: number;
  action: { kind: 'exam' | 'site' | 'audio' } | { kind: 'pdf'; name: string; atts?: Attachment[] } | null; preview: Attachment | null; capture: 'screen' | 'camera' | null; reading: string | null;
}
export const useApp = create<State>(() => ({
  ready: false, transfer: false, version: '', windows: true, encryption: true, settings: null as any, providers: [], projects: [], sessions: [], connectors: [], mcp: [], mcpStates: {}, projectId: '', sessionId: null, items: [], plan: [], usage: zero, run: zero,
  running: {}, pauses: {}, clocks: {}, access: { mode: 'ask', folders: [] }, askFull: false, permissions: [], questions: [], tab: 'plan', panel: false, sidebar: !PHONE, settingsTab: null, palette: false, projectDialog: null, docId: null, file: null, filesTick: 0, docsTick: 0, bankTick: 0, libTick: 0, library: false, backup: null, changesTick: 0, procs: {}, toasts: [], update: { status: 'idle' }, draft: '', attachments: [], dirtyFile: false, dictation: null, speechWork: null, audio: null, speechSetup: false, speechDl: null, speechTick: 0, action: null, preview: null, capture: null, reading: null,
}));
export const set = useApp.setState, get = useApp.getState;

let tid = 0;
export function toast(text: string, level: Toast['level'] = 'info', hint?: string, url?: string, act?: Toast['act']) { const id = ++tid; set(s => ({ toasts: [...s.toasts.slice(-1), { id, level, text, hint, url, act }] })); setTimeout(() => closeToast(id), level === 'error' ? 9000 : 4000); }
export const closeToast = (id: number) => set(s => ({ toasts: s.toasts.filter(t => t.id !== id) }));
export const fail = (e: unknown) => { const x = e as ApiError; toast(x?.message || 'Une erreur est survenue.', 'error', x?.hint, x?.url); };
/** Exécute une action et affiche clairement son erreur éventuelle. */
export async function attempt<T>(fn: () => Promise<T>): Promise<T | undefined> { try { return await fn(); } catch (e) { fail(e); return undefined; } }

export const project = (s: State) => s.projects.find(p => p.id === s.projectId);
export async function refresh() {
  const a = await call('app.state');
  set(s => ({ version: a.version, windows: a.windows, encryption: a.encryption, settings: a.settings, providers: a.providers, projects: a.projects, sessions: a.sessions, connectors: a.connectors, mcp: a.mcp, mcpStates: Object.fromEntries(a.mcpStates.map(m => [m.id, m])), permissions: a.permissions, questions: a.questions, access: a.access, pauses: Object.fromEntries(a.pauses.map(p => [p.sessionId, p])), running: Object.fromEntries(a.running.map(id => [id, s.running[id] ?? 'En cours'])), projectId: s.projectId || ([...a.projects].sort((x, y) => y.openedAt - x.openedAt)[0]?.id ?? '') }));
}
export async function boot() {
  try { listen(); await refresh(); set({ ready: true }); if (MINI) return; welcomeVersion(); void loadProcs(); void call('update.state').then(update => set({ update })).catch(() => {}); }
  catch (e: any) { set({ fatal: [e?.message, e?.hint].filter(Boolean).join(' ') || 'Démarrage impossible.' }); }
}
/** Après une mise à jour, une seule confirmation. */
function welcomeVersion() { const v = get().version; try { const old = localStorage.getItem('version'); if (old && old !== v) toast(`Mise à jour installée : version ${v}.`, 'ok', 'Vos discussions, documents, réglages et clés sont conservés.'); localStorage.setItem('version', v); } catch { /* sans gravité */ } }
export const installUpdate = () => { if (leaveFile()) void attempt(() => call('update.install')); };
const loadProcs = async () => { const id = get().projectId; if (!id) return; const l = await call('proc.list', id).catch(() => []); set({ procs: Object.fromEntries(l.map(p => [p.id, p])) }); };

export async function saveSettings(p: Partial<Settings>) { const r = await attempt(() => call('settings.set', p)); if (r) set({ settings: r }); return r; }

/** Ouvre ce que la mini-fenêtre ou une notification désigne. */
async function goTo(g: Goto) {
  if (g.session) { if (!get().sessions.some(x => x.id === g.session)) await refresh().catch(() => {}); await openSession(g.session); }
  if (g.settings) set({ settingsTab: g.settings as SettingsTab }); if (g.tab) set({ tab: g.tab as Tab, panel: true, ...(g.docId ? { docId: g.docId } : {}) });
}
const leaveFile = () => !get().dirtyFile || confirm('Ce fichier contient des modifications non enregistrées. Les abandonner ?');
export async function openProject(id: string) { if (id !== get().projectId && !leaveFile()) return; set({ projectId: id, sessionId: null, items: [], plan: [], usage: zero, run: zero, docId: null, file: null, dirtyFile: false }); void call('project.update', id, { openedAt: Date.now() }).catch(() => {}); await loadProcs(); }
let wanted = '';
export async function openSession(id: string) {
  const m = get().sessions.find(x => x.id === id); if (m && m.projectId !== get().projectId && !leaveFile()) return; wanted = id;
  await attempt(async () => { const s = await call('session.get', id); if (wanted !== id) return; buf.clear(); set({ library: false }); const change = s.projectId !== get().projectId; set({ sessionId: id, items: s.items, plan: s.plan, usage: s.usage, run: zero, ...(change ? { projectId: s.projectId, docId: null, file: null, dirtyFile: false } : {}) }); if (change) await loadProcs(); });
}
export const newSession = () => { wanted = ''; set({ library: false, sessionId: null, items: [], plan: [], usage: zero, run: zero }); document.querySelector<HTMLTextAreaElement>('#composer')?.focus(); };
export async function removeSession(id: string) { await attempt(async () => { await call('session.remove', id); set(s => ({ sessions: s.sessions.filter(x => x.id !== id) })); if (get().sessionId === id) newSession(); }); }

/** Sans clé, on ouvre les réglages au lieu de perdre ce qui vient d'être préparé. */
export const hasKey = () => { const s = get(); if (s.providers.find(p => p.id === s.settings.model.providerId)?.hasKey) return true; toast('Ajoutez d’abord votre clé API.', 'info', 'Ce que vous avez préparé reste ouvert.'); set({ settingsTab: 'models' }); return false; };
let sending = false;
export async function send(text = get().draft, attachments = get().attachments): Promise<boolean> {
  const s = get(); if (s.sessionId && s.pauses[s.sessionId]) { await resume(); return true; } if (sending || (!text.trim() && !attachments.length) || (s.sessionId && s.running[s.sessionId] !== undefined)) return false; sending = true; set({ library: false });
  try {
    let id = s.sessionId; const made = !id;
    if (!id) { const m = await call('session.create', s.projectId); id = m.id; wanted = id; set({ sessionId: id, items: [], plan: [], usage: zero, run: zero }); }
    try { await call('agent.send', id, text, attachments); } catch (e) { if (made) { await call('session.remove', id).catch(() => {}); set(x => ({ sessionId: null, sessions: x.sessions.filter(y => y.id !== id) })); } throw e; }
    if (text === get().draft) set({ draft: '', attachments: [] }); return true;
  } catch (e) { fail(e); if ((e as ApiError).code === 'no_key') set({ settingsTab: 'models' }); return false; } finally { sending = false; }
}
/** Tâches visées par Pause, Continuer et Arrêter : celle de la discussion ouverte, sinon toutes celles qui travaillent. */
export const targets = (s: State) => (s.sessionId && s.running[s.sessionId] !== undefined ? [s.sessionId] : Object.keys(s.running));
export const isHeld = (s: State) => { const l = targets(s); return !!l.length && l.every(id => s.pauses[id]); };
export const stop = () => { const s = get(); const id = s.sessionId && s.running[s.sessionId] !== undefined ? s.sessionId : undefined; void attempt(() => call('agent.stop', id)); };
export const pause = () => { const s = get(); for (const id of targets(s)) if (!s.pauses[id]) void attempt(() => call('agent.pause', id)); };
/** Reprend. La remarque écrite pendant la pause ne part que vers la discussion ouverte. */
let resuming = false;
export async function resume() {
  const s = get(), ids = targets(s).filter(id => s.pauses[id]); if (!ids.length || resuming) return; resuming = true; const { draft, attachments } = s;
  for (const id of ids) await attempt(async () => { if (id !== s.sessionId) return void await call('agent.resume', id); await call('agent.resume', id, draft, attachments); if (get().draft === draft) set({ draft: '', attachments: [] }); }); resuming = false;
}
export const togglePause = () => { if (isHeld(get())) void resume(); else pause(); };
export async function setAccess(mode: AccessMode, folders?: string[], confirmed?: boolean) { await attempt(async () => { const a = await call('access.set', mode, folders, confirmed); set({ access: a }); toast({ ask: 'L’agent demande votre accord avant chaque action sensible.', partial: 'L’agent est libre dans les dossiers choisis.', full: 'Accès total activé.' }[a.mode], a.mode === 'full' ? 'info' : 'ok'); }); }
/** Dans la mini-fenêtre, il n'y a pas de panneau : la grande fenêtre prend le relais. */
export const show = (tab: Tab, more: Partial<State> = {}) => { if (MINI) void call('window.main', { session: get().sessionId ?? undefined, tab, docId: more.docId ?? undefined }).catch(() => {}); else set({ tab, panel: true, ...more }); };
/** Sur téléphone, le panneau couvrirait la discussion : l'onglet est prêt, mais ne s'ouvre pas tout seul. */
const auto: typeof show = (tab, more) => { if (PHONE) set({ tab, ...more }); else if (!MINI) show(tab, more); };

// Les fragments de texte arrivent très vite : on les regroupe pour garder un affichage fluide.
const buf = new Map<string, string>(); let timer: ReturnType<typeof setTimeout> | undefined;
const flush = () => { timer = undefined; if (!buf.size) return; const b = new Map(buf); buf.clear(); set(s => ({ items: s.items.map(i => (i.type === 'assistant' && b.has(i.id) ? { ...i, text: i.text + b.get(i.id) } : i)) })); };

function listen() {
  onEvent((k, d: any) => {
    const s = get(), here = d?.sessionId === s.sessionId;
    switch (k) {
      case 'item': { if (!here) return; buf.delete(d.item.id); const i = s.items.findIndex(x => x.id === d.item.id); set({ items: i < 0 ? [...s.items, d.item] : s.items.map((x, j) => (j === i ? d.item : x)) }); break; }
      case 'delta': if (here) { buf.set(d.itemId, (buf.get(d.itemId) ?? '') + d.text); timer ??= setTimeout(flush, 45); } break;
      case 'speech': if (d.type === 'work') { set({ speechWork: { s: d.s, of: d.of, max: d.max } }); break; } if (d.type === 'worked') { set({ speechWork: null, speechTick: s.speechTick + 1 }); break; } set(d.type === 'download' ? { speechDl: { id: d.id, done: d.done } } : { speechDl: null, speechTick: s.speechTick + 1 }); break;
      case 'session': set({ sessions: [d, ...s.sessions.filter(x => x.id !== d.id)].sort((a, b) => b.updatedAt - a.updatedAt) }); break;
      case 'plan': if (here) set({ plan: d.plan, ...(d.plan.length && !s.plan.length && !s.panel && !MINI ? { panel: !PHONE, tab: 'plan' as Tab } : {}) }); break;
      case 'usage': if (here) set({ usage: d.usage, run: d.run }); break;
      case 'run': { const r = { ...s.running }; if (d.running) r[d.sessionId] = d.phase ?? 'En cours'; else delete r[d.sessionId]; const c = { ...s.clocks }; if (!d.running) delete c[d.sessionId]; else c[d.sessionId] ??= { t0: Date.now(), idle: 0 }; set({ running: r, clocks: c }); break; }
      case 'pause': { const p = { ...s.pauses }, c = s.clocks[d.sessionId]; if (d.state === 'off') delete p[d.sessionId]; else p[d.sessionId] = d; let n = c; if (c && d.state !== 'off') n = { ...c, since: c.since ?? Date.now() }; else if (c?.since) n = { t0: c.t0, idle: c.idle + Date.now() - c.since }; set({ pauses: p, ...(n ? { clocks: { ...s.clocks, [d.sessionId]: n } } : {}) }); break; }
      case 'access': set({ access: d }); break;
      case 'permission': set({ permissions: [...s.permissions.filter(p => p.id !== d.id), d] }); break;
      case 'permissionDone': set({ permissions: s.permissions.filter(p => p.id !== d.id) }); break;
      case 'question': set({ questions: [...s.questions.filter(p => p.id !== d.id), d] }); break;
      case 'questionDone': set({ questions: s.questions.filter(p => p.id !== d.id) }); break;
      case 'changes': set({ changesTick: s.changesTick + 1 }); break;
      case 'files': if (d.projectId === s.projectId) set({ filesTick: s.filesTick + 1 }); break;
      case 'library': set({ libTick: s.libTick + 1 }); break;
      case 'bank': set({ bankTick: s.bankTick + 1 }); break;
      case 'document': if (d.projectId === s.projectId) set({ docsTick: s.docsTick + 1 }); break;
      case 'preview': if (d.projectId === s.projectId) auto('preview'); break;
      case 'proc': if (d.projectId === s.projectId) { set({ procs: { ...s.procs, [d.id]: { ...d, log: s.procs[d.id]?.log ?? '' } } }); if (d.url && d.running && !s.procs[d.id]?.url) auto('preview'); } break;
      case 'procData': { const p = s.procs[d.id]; if (p) set({ procs: { ...s.procs, [d.id]: { ...p, log: (p.log + d.data).slice(-60_000) } } }); break; }
      case 'mcp': set({ mcpStates: { ...s.mcpStates, [d.id]: d } }); break;
      case 'update': set({ update: d }); break;
      case 'command': if (d.name === 'shown') { if (MINI) void refresh().then(() => document.querySelector<HTMLTextAreaElement>('#composer')?.focus(), () => {}); } else if (!MINI) void goTo(d); break;
    }
  });
}
