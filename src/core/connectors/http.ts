import type { Host } from '../host';
import { StudioError } from '../util';
/** Appel JSON à un service connecté, avec des erreurs lisibles. */
export async function api(host: Host, service: string, url: string, token: string, o: { method?: string; body?: any; headers?: Record<string, string>; signal?: AbortSignal } = {}): Promise<any> {
  let r: Response; const raw = Buffer.isBuffer(o.body);
  try { r = await host.fetch(url, { method: o.method ?? 'GET', signal: o.signal ? AbortSignal.any([o.signal, AbortSignal.timeout(60_000)]) : AbortSignal.timeout(60_000), headers: { authorization: `Bearer ${token}`, accept: 'application/json', 'user-agent': 'AgentStudio', ...(o.body !== undefined && !raw ? { 'content-type': 'application/json' } : {}), ...o.headers }, body: o.body === undefined ? undefined : raw ? o.body : JSON.stringify(o.body) }); }
  catch { if (o.signal?.aborted) throw new StudioError('aborted', 'Arrêté.'); throw new StudioError('network', `Connexion à ${service} impossible.`, 'Vérifiez votre connexion Internet.'); }
  const t = await r.text(); let j: any; try { j = t ? JSON.parse(t) : null; } catch { j = t; }
  if (r.ok) return j;
  const why = String(j?.error?.message ?? j?.message ?? j?.msg ?? j?.error ?? (typeof j === 'string' ? j : '')).slice(0, 400);
  if (r.status === 401) throw new StudioError('key_refused', `${service} a refusé votre jeton d’accès.`, 'Créez un nouveau jeton, puis reconnectez le service dans Réglages › Connecteurs.');
  if (r.status === 403) throw new StudioError('forbidden', `${service} n’autorise pas cette action.`, why || 'Vérifiez les droits accordés à votre jeton.');
  throw new StudioError('connector', `${service} a répondu ${r.status}.`, why);
}
