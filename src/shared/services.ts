/** Services d'IA connus et reconnaissance d'une clé d'après sa forme. Aucun appel réseau ici. */
import type { ProviderKind } from './types';

export interface Service {
  id: string; name: string; kind: ProviderKind; baseUrl: string;
  /** Forme propre à ce service. Absente = la clé ne permet pas de le reconnaître avec certitude. */
  shape?: RegExp;
  keys: string;
  /** Modèles à essayer en premier, du plus souhaitable au moins souhaitable. */
  prefer: RegExp[];
  /** Modèle automatique du service, toujours essayé d'abord. */
  auto?: string;
}

export const SERVICES: Service[] = [
  { id: 'arena', name: 'Arena', kind: 'openai', baseUrl: 'https://api.arena.ai/v1', keys: 'https://platform.arena.ai/dashboard/keys', prefer: [], auto: 'arena-auto' },
  { id: 'openrouter', name: 'OpenRouter', kind: 'openai', baseUrl: 'https://openrouter.ai/api/v1', shape: /^sk-or-/, keys: 'https://openrouter.ai/settings/keys', prefer: [], auto: 'openrouter/auto' },
  { id: 'openai', name: 'OpenAI', kind: 'openai', baseUrl: 'https://api.openai.com/v1', shape: /^sk-(proj|svcacct|admin)-|^sk-[\w-]*T3BlbkFJ/, keys: 'https://platform.openai.com/api-keys', prefer: [/^gpt-\d+(\.\d+)?$/, /^gpt-\d/] },
  { id: 'anthropic', name: 'Anthropic', kind: 'anthropic', baseUrl: 'https://api.anthropic.com/v1', shape: /^sk-ant-/, keys: 'https://console.anthropic.com/settings/keys', prefer: [/sonnet/, /haiku/, /^claude/] },
  { id: 'gemini', name: 'Gemini', kind: 'openai', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', shape: /^AIza[\w-]{20,}$|^AQ\.[\w-]{16,}$/, keys: 'https://aistudio.google.com/apikey', prefer: [/^gemini-[\d.]+-flash$/, /^gemini-flash-latest$/, /^gemini-[\d.]+-pro/, /^gemini/] },
  { id: 'groq', name: 'Groq', kind: 'openai', baseUrl: 'https://api.groq.com/openai/v1', shape: /^gsk_/, keys: 'https://console.groq.com/keys', prefer: [/gpt-oss-120b/, /llama-.*70b/, /gpt-oss|qwen|kimi|llama/] },
  { id: 'nvidia', name: 'NVIDIA', kind: 'openai', baseUrl: 'https://integrate.api.nvidia.com/v1', shape: /^nvapi-/, keys: 'https://build.nvidia.com/settings/api-keys', prefer: [/llama-3\.3-70b-instruct$/, /nemotron.*(super|nano)/, /gpt-oss/, /instruct$/] },
  { id: 'xai', name: 'xAI', kind: 'openai', baseUrl: 'https://api.x.ai/v1', shape: /^xai-/, keys: 'https://console.x.ai', prefer: [/^grok-\d/] },
  { id: 'cerebras', name: 'Cerebras', kind: 'openai', baseUrl: 'https://api.cerebras.ai/v1', shape: /^csk-/, keys: 'https://cloud.cerebras.ai', prefer: [/gpt-oss|qwen|llama/] },
  { id: 'fireworks', name: 'Fireworks', kind: 'openai', baseUrl: 'https://api.fireworks.ai/inference/v1', shape: /^fw_/, keys: 'https://app.fireworks.ai/settings/users/api-keys', prefer: [/kimi|glm|deepseek|qwen|llama/] },
  { id: 'together', name: 'Together', kind: 'openai', baseUrl: 'https://api.together.xyz/v1', shape: /^tgp_v1_/, keys: 'https://api.together.ai/settings/api-keys', prefer: [/llama-3\.3-70b.*turbo/i, /qwen|kimi|deepseek|llama/i] },
  { id: 'huggingface', name: 'Hugging Face', kind: 'openai', baseUrl: 'https://router.huggingface.co/v1', shape: /^hf_/, keys: 'https://huggingface.co/settings/tokens', prefer: [/gpt-oss-120b/, /qwen|kimi|llama/i] },
  { id: 'perplexity', name: 'Perplexity', kind: 'openai', baseUrl: 'https://api.perplexity.ai', shape: /^pplx-/, keys: 'https://www.perplexity.ai/settings/api', prefer: [/^sonar-pro$/, /^sonar/] },
  // Leurs clés n'ont pas de forme propre : l'utilisateur doit choisir lui-même.
  { id: 'mistral', name: 'Mistral', kind: 'openai', baseUrl: 'https://api.mistral.ai/v1', keys: 'https://console.mistral.ai/api-keys', prefer: [/^mistral-(medium|large)-latest$/, /latest$/] },
  { id: 'deepseek', name: 'DeepSeek', kind: 'openai', baseUrl: 'https://api.deepseek.com/v1', keys: 'https://platform.deepseek.com/api_keys', prefer: [/chat|flash/, /^deepseek/] },
  { id: 'moonshot', name: 'Moonshot (Kimi)', kind: 'openai', baseUrl: 'https://api.moonshot.ai/v1', keys: 'https://platform.moonshot.ai/console/api-keys', prefer: [/^kimi/] },
];

/** Jetons d'autres outils, souvent collés ici par erreur. */
const OTHER: [RegExp, string][] = [[/^(gh[pousr]_|github_pat_)/, 'GitHub'], [/^sbp_/, 'Supabase'], [/^(sk|rk|pk)_(live|test)_/, 'Stripe'], [/^xox[abp]-/, 'Slack']];

export const cleanKey = (k: string) => k.trim().replace(/^(authorization\s*:\s*)?bearer\s+/i, '').replace(/^["']|["']$/g, '');
/** Service reconnu avec certitude, ou « foreign » si ce n'est pas une clé d'IA. */
export function detectKey(raw: string): { service?: Service; foreign?: string } {
  const k = cleanKey(raw), foreign = OTHER.find(([r]) => r.test(k))?.[1]; if (foreign) return { foreign };
  return { service: SERVICES.find(s => s.shape?.test(k)) };
}
export const serviceOf = (p: { baseUrl: string }) => SERVICES.find(s => p.baseUrl.replace(/\/+$/, '') === s.baseUrl);

/** Modèles qui ne discutent pas : inutiles à l'agent. */
const NOT_CHAT = /embed|whisper|\btts\b|-tts|dall-e|moderation|transcri|rerank|imagen|\bveo\b|veo-|\bsora\b|sora-|speech|gpt-image|gpt-audio|realtime|guard|\baqa\b|parakeet|canary-/i;
export const chatModels = <T extends { id: string }>(l: T[]) => { const x = l.filter(m => !NOT_CHAT.test(m.id)); return x.length ? x : l; };
/** Ordre d'essai pour le test de connexion. */
export function rankModels<T extends { id: string }>(l: T[], prefer: RegExp[] = []) {
  const score = (m: T) => { const i = prefer.findIndex(r => r.test(m.id)); return (i < 0 ? 99 : i) * 10 + (/preview|exp|beta|free/i.test(m.id) ? 5 : 0); };
  return l.map((m, i) => ({ m, i, s: score(m) })).sort((a, b) => a.s - b.s || a.i - b.i).map(x => x.m);
}
