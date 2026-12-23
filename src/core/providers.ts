import type { LlmMessage, ModelInfo, Part, Provider, ToolCall } from '../shared/types';
import { chatModels, rankModels, serviceOf } from '../shared/services';
import { sleep, StudioError } from './util';

export interface ToolDef { name: string; description: string; parameters: Record<string, any> }
export interface ChatRequest {
  provider: Omit<Provider, 'hasKey'>; key: string; model: string; system: string; messages: LlmMessage[];
  tools?: ToolDef[]; maxTokens: number; signal: AbortSignal; onText?: (t: string) => void; onRetry?: (msg: string) => void;
  /** Retient une nouvelle tentative pendant une pause. */
  hold?: () => Promise<void>;
}
export interface ChatResult { text: string; toolCalls: ToolCall[]; input: number; output: number; cost?: number; truncated: boolean }

const join = (b: string, p: string) => b.replace(/\/+$/, '') + p;
const anthropicPath = (b: string) => join(b.replace(/\/v1\/?$/, ''), '/v1/messages');
const num = (h: Headers, k: string) => { const v = h.get(k); if (!v) return undefined; const n = Number(v); return Number.isFinite(n) ? n * 1000 : Math.max(0, Date.parse(v) - Date.now()) || undefined; };

/** Traduit une erreur du fournisseur en message clair, sans jamais recopier la clé. */
export function httpError(p: { name: string }, status: number, body: string, headers = new Headers()): StudioError {
  let e: any = {}; try { const j = JSON.parse(body); e = (Array.isArray(j) ? j[0] : j)?.error ?? j; } catch { /* corps non JSON */ }
  if (typeof e === 'string') e = { message: e };
  const code = String(e.code ?? e.type ?? ''), raw = String(e.metadata?.raw ?? e.message ?? '').slice(0, 300);
  const all = `${code} ${e.type ?? ''} ${raw}`.toLowerCase(), url = typeof e.billing_url === 'string' && /^https:\/\//.test(e.billing_url) ? e.billing_url : undefined;
  const mk = (c: string, m: string, h?: string, x: object = {}) => new StudioError(c, m, h, { status, url, ...x });
  if (status === 402 || /insufficient_quota|credit balance|out_of_credits|insufficient_credits|billing_hard_limit/.test(all)) {
    if (/paid_credits_required/.test(all)) return mk('no_credit', 'Vos crédits promotionnels ne couvrent que « Arena Auto ».', 'Choisissez « Arena Auto » ou ajoutez des crédits chez Arena.');
    return mk('no_credit', `Crédit épuisé chez ${p.name}.`, 'Ajoutez du crédit sur votre compte, ou changez de modèle. Votre travail est conservé.');
  }
  if (status === 401 || /invalid.{0,12}api.?key|incorrect.{0,12}api.?key|api.?key.{0,12}(not valid|invalid|expired)|api_key_invalid|authentication_error|authorization failed|authentication failed/.test(all)) return mk('key_refused', `Clé refusée par ${p.name}.`, 'Vérifiez qu’elle est complète et active, puis collez-la de nouveau dans Réglages › Modèles.');
  if (status !== 429 && status < 500 && /tools?\b.{0,40}(not supported|unsupported|not enabled)|(not|n't) support.{0,30}(tool|function)|support tool use/.test(all)) return mk('model', 'Ce modèle ne peut pas agir : il n’accepte pas les outils.', 'Choisissez un autre modèle dans la barre du haut.');
  if (status === 403) return mk('forbidden', `${p.name} n’autorise pas cette demande.`, raw || 'Votre clé n’a pas accès à ce modèle, ou une limite de dépense est atteinte.');
  if (status === 429) return mk('rate_limit', `${p.name} reçoit trop de demandes.`, 'Réessayez dans un instant.', { retryable: true, retryAfter: num(headers, 'retry-after') });
  if (status === 413 || /context.{0,20}length|maximum context|prompt is too long|too many tokens/.test(all)) return mk('too_long', 'La discussion est trop longue pour ce modèle.', 'Ouvrez une nouvelle discussion ou choisissez un modèle à plus grand contexte.');
  if (/unsupported_model|model_not|model not|not a valid model|no endpoints found/.test(all) || (status === 404 && /model/.test(all))) return mk('model', 'Ce modèle n’est pas disponible.', raw || 'Choisissez-en un autre dans la liste.');
  if (status === 404) return mk('not_found', `Adresse introuvable chez ${p.name}.`, 'Vérifiez l’adresse de l’API.');
  if (status >= 500) return mk('server', `${p.name} est momentanément indisponible.`, raw || 'Réessayez dans quelques instants.', { retryable: true, retryAfter: num(headers, 'retry-after') });
  return mk('bad_request', `${p.name} a refusé la demande (${status}).`, raw);
}
export const networkError = (p: { name: string }) => new StudioError('network', `Connexion à ${p.name} impossible.`, 'Vérifiez votre connexion Internet, puis réessayez. Votre travail est conservé.', { retryable: true });

const headersFor = (p: { kind: string; baseUrl: string }, key: string): Record<string, string> => p.kind === 'anthropic'
  ? { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' }
  : { 'content-type': 'application/json', ...(key ? { authorization: `Bearer ${key}` } : {}), ...(p.baseUrl.includes('openrouter.ai') ? { 'X-Title': 'Agent Studio' } : {}) };

// ── Conversion des messages ──
const oaParts = (c: Part[], img: boolean) => c.every(x => x.type === 'text') || !img
  ? c.map(x => (x.type === 'text' ? x.text : '[image non transmise : ce modèle ne lit pas les images]')).join('\n')
  : c.map(x => (x.type === 'text' ? { type: 'text', text: x.text } : { type: 'image_url', image_url: { url: `data:${x.mime};base64,${x.data}` } }));
export const toOpenAI = (system: string, ms: LlmMessage[], img = true) => [{ role: 'system', content: system }, ...ms.map(m =>
  m.role === 'user' ? { role: 'user', content: oaParts(m.content, img) }
  : m.role === 'tool' ? { role: 'tool', tool_call_id: m.callId, content: m.text }
  : { role: 'assistant', content: m.text || null, ...(m.toolCalls.length ? { tool_calls: m.toolCalls.map(t => ({ id: t.id, type: 'function', function: { name: t.name, arguments: t.args || '{}' } })) } : {}) })];
const parse = (s: string) => { try { const v = JSON.parse(s || '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; } };
export function toAnthropic(ms: LlmMessage[], img = true) {
  const out: { role: 'user' | 'assistant'; content: any[] }[] = [];
  const push = (role: 'user' | 'assistant', c: any[]) => { if (!c.length) return; const l = out.at(-1); if (l?.role === role) l.content.push(...c); else out.push({ role, content: c }); };
  for (const m of ms) {
    if (m.role === 'user') push('user', m.content.map(x => x.type === 'text' ? { type: 'text', text: x.text || ' ' } : img ? { type: 'image', source: { type: 'base64', media_type: x.mime, data: x.data } } : { type: 'text', text: '[image non transmise]' }));
    else if (m.role === 'tool') push('user', [{ type: 'tool_result', tool_use_id: m.callId, content: m.text || '(vide)' }]);
    else push('assistant', [...(m.text.trim() ? [{ type: 'text', text: m.text }] : []), ...m.toolCalls.map(t => ({ type: 'tool_use', id: t.id, name: t.name, input: parse(t.args) }))]);
  }
  return out;
}

async function* sse(res: Response): AsyncGenerator<any> {
  const dec = new TextDecoder(); let buf = '';
  for await (const chunk of res.body as any as AsyncIterable<Uint8Array>) {
    buf += dec.decode(chunk, { stream: true });
    for (let i; (i = buf.indexOf('\n')) >= 0;) {
      const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (!l.startsWith('data:')) continue;
      const d = l.slice(5).trim(); if (d === '[DONE]') return;
      if (d) try { yield JSON.parse(d); } catch { /* fragment incomplet */ }
    }
  }
}

export class Llm {
  constructor(private f: typeof fetch) {}
  /** Options que certains serveurs refusent : on les retire après un premier refus. */
  private quirks = new Map<string, Set<string>>();

  async chat(r: ChatRequest): Promise<ChatResult> {
    const qk = r.provider.id + '|' + r.model, q = this.quirks.get(qk) ?? new Set<string>(); this.quirks.set(qk, q);
    let started = false;
    for (let attempt = 0; ; ) {
      try { return await this.once({ ...r, onText: t => { started = true; r.onText?.(t); } }, q); }
      catch (e: any) {
        if (r.signal.aborted) throw new StudioError('aborted', 'Arrêté.');
        const err = e instanceof StudioError ? e : networkError(r.provider), hint = (err.hint ?? '').toLowerCase();
        if (err.extra.status && [400, 404, 422].includes(err.extra.status)) {
          const fix = /stream_options/.test(hint) ? 'nousage' : /max_completion_tokens/.test(hint) && !q.has('mct') ? 'mct' : /image|vision|multimodal/.test(hint) ? 'noimg' : undefined;
          if (fix && !q.has(fix)) { q.add(fix); if (fix === 'noimg') r.onRetry?.('Ce modèle ne lit pas les images : je continue sans elles.'); continue; }
        }
        // Une réponse déjà commencée n'est pas rejouée en silence : elle serait affichée deux fois.
        if (!err.extra.retryable || attempt >= 4 || started) throw err;
        const wait = Math.min(err.extra.retryAfter ?? 1000 * 2 ** attempt + Math.random() * 400, 60_000); attempt++;
        r.onRetry?.(`${err.message} Nouvel essai dans ${Math.max(1, Math.round(wait / 1000))} s (${attempt}/4).`);
        await sleep(wait, r.signal); await r.hold?.();
      }
    }
  }

  private async once(r: ChatRequest, q: Set<string>): Promise<ChatResult> {
    const p = r.provider, img = !q.has('noimg');
    const an = p.kind === 'anthropic';
    const body = an ? {
      model: r.model, max_tokens: r.maxTokens, stream: true, messages: toAnthropic(r.messages, img),
      system: [{ type: 'text', text: r.system, cache_control: { type: 'ephemeral' } }],
      ...(r.tools?.length ? { tools: r.tools.map(t => ({ name: t.name, description: t.description, input_schema: t.parameters })) } : {}),
    } : {
      model: r.model, stream: true, messages: toOpenAI(r.system, r.messages, img),
      [p.baseUrl.includes('api.openai.com') || q.has('mct') ? 'max_completion_tokens' : 'max_tokens']: r.maxTokens,
      ...(q.has('nousage') ? {} : { stream_options: { include_usage: true } }),
      ...(p.baseUrl.includes('openrouter.ai') ? { usage: { include: true } } : {}),
      ...(r.tools?.length ? { tools: r.tools.map(t => ({ type: 'function', function: t })), tool_choice: 'auto' } : {}),
    };
    const res = await this.f(an ? anthropicPath(p.baseUrl) : join(p.baseUrl, '/chat/completions'), { method: 'POST', headers: headersFor(p, r.key), body: JSON.stringify(body), signal: r.signal });
    if (!res.ok) throw httpError(p, res.status, await res.text().catch(() => ''), res.headers);
    const out: ChatResult = { text: '', toolCalls: [], input: 0, output: 0, truncated: false };
    const say = (t: string) => { if (t) { out.text += t; r.onText?.(t); } };
    const usage = (u: any) => { if (!u) return; out.input = u.prompt_tokens ?? out.input; out.output = u.completion_tokens ?? out.output; if (typeof u.cost === 'number') out.cost = u.cost; };

    if (!(res.headers.get('content-type') ?? '').includes('event-stream')) {
      const j: any = await res.json(); if (j.error) throw httpError(p, Number(j.error.code) || 500, JSON.stringify(j));
      if (an) {
        for (const c of j.content ?? []) if (c.type === 'text') say(c.text); else if (c.type === 'tool_use') out.toolCalls.push({ id: c.id, name: c.name, args: JSON.stringify(c.input) });
        out.input = j.usage?.input_tokens ?? 0; out.output = j.usage?.output_tokens ?? 0; out.truncated = j.stop_reason === 'max_tokens';
      } else {
        const m = j.choices?.[0]?.message; say(m?.content ?? '');
        for (const t of m?.tool_calls ?? []) out.toolCalls.push({ id: t.id, name: t.function.name, args: t.function.arguments });
        usage(j.usage); out.truncated = j.choices?.[0]?.finish_reason === 'length';
      }
      return out;
    }
    const calls = new Map<number, ToolCall>(); let finished = false;
    for await (const ev of sse(res)) {
      if (ev.error || ev.type === 'error') { const e = ev.error ?? ev; throw httpError(p, Number(e.code) || (e.type === 'overloaded_error' ? 529 : e.type === 'rate_limit_error' ? 429 : 500), JSON.stringify({ error: e })); }
      if (an) {
        if (ev.type === 'message_start') { const u = ev.message?.usage ?? {}; out.input = (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0); }
        else if (ev.type === 'content_block_start' && ev.content_block?.type === 'tool_use') calls.set(ev.index, { id: ev.content_block.id, name: ev.content_block.name, args: '' });
        else if (ev.type === 'content_block_delta') { if (ev.delta.type === 'text_delta') say(ev.delta.text); else if (ev.delta.type === 'input_json_delta') { const c = calls.get(ev.index); if (c) c.args += ev.delta.partial_json; } }
        else if (ev.type === 'message_delta') { out.output = ev.usage?.output_tokens ?? out.output; out.truncated = ev.delta?.stop_reason === 'max_tokens'; }
        else if (ev.type === 'message_stop') finished = true;
      } else {
        usage(ev.usage); const ch = ev.choices?.[0]; if (!ch) continue;
        say(ch.delta?.content ?? '');
        for (const t of ch.delta?.tool_calls ?? []) {
          const i = t.index ?? calls.size, c = calls.get(i) ?? { id: '', name: '', args: '' };
          if (t.id) c.id = t.id; if (t.function?.name) c.name ||= t.function.name; c.args += t.function?.arguments ?? ''; calls.set(i, c);
        }
        if (ch.finish_reason) { finished = true; out.truncated = ch.finish_reason === 'length'; }
      }
    }
    out.toolCalls = [...calls.values()].filter(c => c.name).map((c, i) => ({ ...c, id: c.id || `call_${Date.now()}_${i}` }));
    if (!finished && !out.text && !out.toolCalls.length) throw networkError(p);
    // Flux coupé au milieu d'un appel d'outil : l'argument serait incomplet.
    if (!finished) { out.truncated = true; }
    return out;
  }

  private async get(p: { name: string; kind: string; baseUrl: string }, key: string, url: string): Promise<any> {
    let res: Response;
    try { res = await this.f(url, { headers: headersFor(p as any, key), signal: AbortSignal.timeout(20_000) }); } catch { throw networkError(p); }
    if (!res.ok) throw httpError(p, res.status, await res.text().catch(() => ''), res.headers);
    return res.json().catch(() => { throw new StudioError('bad_request', `${p.name} n’a pas renvoyé une réponse lisible.`, 'Vérifiez l’adresse de l’API.'); });
  }

  /** Vérifie la clé, charge la liste des modèles, puis envoie un message minuscule pour confirmer le crédit. */
  async test(p: Omit<Provider, 'hasKey'>, key: string, model: string): Promise<{ models: ModelInfo[]; note: string; model: string }> {
    const notes: string[] = [];
    // La liste des modèles d'OpenRouter est publique : seule /key prouve que la clé est valable.
    if (p.baseUrl.includes('openrouter.ai')) {
      const k = await this.get(p, key, join(p.baseUrl, '/key')); const left = k?.data?.limit_remaining;
      if (typeof left === 'number') notes.push(`${left.toFixed(2)} $ restants sur cette clé`);
    }
    let models: ModelInfo[] = [];
    try {
      const j = await this.get(p, key, p.kind === 'anthropic' ? join(p.baseUrl.replace(/\/v1\/?$/, ''), '/v1/models?limit=200') : join(p.baseUrl, '/models'));
      models = chatModels((Array.isArray(j) ? j : j.data ?? j.models ?? []).map(toModel).filter((m: ModelInfo) => m.id));
    } catch (e) { if (!(e instanceof StudioError) || e.code !== 'not_found') throw e; notes.push('liste des modèles non fournie'); }
    if (!models.some(m => m.inPrice)) await this.fillPrices(models);
    // Le modèle demandé d'abord, puis les plus courants du même service : certains sont listés sans être ouverts à cette clé.
    const wanted = model && (!models.length || /auto$/.test(model) || models.some(m => m.id === model)) ? [model] : [], svc = serviceOf(p);
    const tries = [...new Set([...wanted, ...(svc?.auto ? [svc.auto] : []), ...rankModels(models, svc?.prefer).map(m => m.id)])].slice(0, 5); if (!tries.length) throw new StudioError('model', `${p.name} n’a donné aucune liste de modèles.`, 'Indiquez le nom exact d’un modèle, puis réessayez.');
    for (let i = 0; ; i++) try { await this.chat({ provider: p, key, model: tries[i], system: 'Réponds par le mot OK.', messages: [{ role: 'user', content: [{ type: 'text', text: 'OK ?' }] }], maxTokens: 256, signal: AbortSignal.timeout(60_000) }); return { models, note: notes.join(' · '), model: tries[i] }; }
      catch (e: any) { if (i + 1 >= tries.length || !['model', 'bad_request', 'not_found', 'forbidden'].includes(e?.code)) throw e; }
  }

  /** Prix publics d'OpenRouter, utilisés comme estimation quand le fournisseur n'indique rien. */
  private async fillPrices(models: ModelInfo[]) {
    try {
      const res = await this.f('https://openrouter.ai/api/v1/models', { signal: AbortSignal.timeout(8000) }); if (!res.ok) return;
      const norm = (s: string) => s.toLowerCase().replace(/^.*\//, '').replace(/-(\d{8}|latest)$/, '').replace(/\./g, '-');
      const by = new Map<string, ModelInfo>(((await res.json()) as any).data.map((m: any) => [norm(m.id), toModel(m)]));
      for (const m of models) { const x = by.get(norm(m.id)); if (x) { m.inPrice = x.inPrice; m.outPrice = x.outPrice; m.context ??= x.context; } }
    } catch { /* les prix restent inconnus et sont affichés comme tels */ }
  }
}

function toModel(m: any): ModelInfo {
  const per = (v: any) => (v === undefined || v === null || !(Number(v) >= 0) ? undefined : Number(v) * 1e6);
  return { id: String(m.id ?? m.name ?? '').replace(/^models\//, ''), name: m.display_name ?? (m.name && m.name !== m.id ? m.name : undefined), inPrice: per(m.pricing?.prompt) ?? m.pricing?.input, outPrice: per(m.pricing?.completion) ?? m.pricing?.output, context: m.context_length ?? m.context_window ?? undefined, ...(m.architecture?.input_modalities?.includes('audio') ? { audio: true } : {}) };
}
export const estimateTokens = (ms: LlmMessage[], extra = 0) => Math.ceil(ms.reduce((n, m) => n + (m.role === 'user' ? m.content.reduce((k, c) => k + (c.type === 'text' ? c.text.length : 5000), 0) : m.role === 'tool' ? m.text.length : m.text.length + m.toolCalls.reduce((k, t) => k + t.args.length, 0)), extra) / 3.6);
