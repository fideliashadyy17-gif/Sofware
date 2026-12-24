import type { Api } from '../core/studio';
import type { Events, Goto, MiniState, PublicError, Settings, UpdateState } from '../shared/types';

/** Cette page est la mini-fenêtre. */
export const MINI = location.search === '?mini';

/** Actions propres à la fenêtre, fournies par le processus principal d'Electron. */
export interface WindowApi {
  'window.theme': (c: { bg: string; ink: string; dark: boolean; title: string }) => Promise<void>;
  'mini.state': () => Promise<MiniState>;
  'mini.set': (x: { on: boolean; shortcut: string }) => Promise<{ mini: MiniState; settings: Settings }>;
  'mini.show': () => Promise<void>;
  'mini.hide': () => Promise<void>;
  'mini.size': (h: number, tall: boolean) => Promise<void>;
  'window.main': (g?: Goto) => Promise<void>;
  'update.state': () => Promise<UpdateState>;
  'update.check': () => Promise<UpdateState>;
  'update.install': () => Promise<void>;
}
export type FullApi = Api & WindowApi;
type Reply = { v?: any; e?: PublicError };
interface Transport { call(name: string, args: unknown[]): Promise<Reply>; on(cb: (k: string, d: any) => void): void }
declare const __HARNESS__: boolean, __PHONE__: boolean;
/** Version Android : la même interface, dans la WebView du téléphone. */
export const PHONE = __PHONE__;
declare global { interface Window { studio?: Transport } }

const web = (): Transport => ({
  call: async (name, args) => (await fetch('/api', { method: 'POST', body: JSON.stringify({ name, args }) })).json(),
  on: cb => { new EventSource('/events').onmessage = e => { const { k, d } = JSON.parse(e.data); cb(k, d); }; },
});
/** Sur Android, Java donne l'adresse et le jeton du noyau, puis l'interface lui parle directement. */
const phone = (): Transport => {
  // Juste après un rechargement, Capacitor peut répondre à l'ancienne page : la réponse se perd. On redemande jusqu'à l'obtenir.
  const link = new Promise<{ port: number; token: string }>((ok, ko) => { const ask = () => (window as any).Capacitor.nativePromise('Studio', 'link', {}).then(ok, ko).finally(() => clearInterval(again)), again = setInterval(ask, 1200); ask(); });
  return {
    call: async (name, args) => { const l = await link; return (await fetch(`http://127.0.0.1:${l.port}/api`, { method: 'POST', body: JSON.stringify({ t: l.token, name, args }) })).json(); },
    on: cb => { void link.then(l => { new EventSource(`http://127.0.0.1:${l.port}/events?t=${l.token}`).onmessage = e => { const { k, d } = JSON.parse(e.data); cb(k, d); }; }); },
  };
};
const t: Transport = PHONE ? phone() : __HARNESS__ ? web() : window.studio!;

export class ApiError extends Error { code: string; hint?: string; url?: string; constructor(e: PublicError) { super(e.message); this.code = e.code; this.hint = e.hint; this.url = e.url; } }
export async function call<K extends keyof FullApi>(name: K, ...args: Parameters<FullApi[K]>): Promise<Awaited<ReturnType<FullApi[K]>>> {
  const r = await t.call(name, args); if (r.e) throw new ApiError(r.e); return r.v;
}
const subs: ((k: any, d: any) => void)[] = [];
export function onEvent(cb: <K extends keyof Events>(k: K, d: Events[K]) => void) { if (!subs.length) t.on((k, d) => subs.forEach(f => f(k, d))); subs.push(cb as any); }
