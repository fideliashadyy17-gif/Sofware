/** Transcription de la voix : modèles locaux, services capables d'écouter, découpage du son. Aucun appel réseau ici. */
import { serviceOf } from './services';
import type { ModelInfo, Provider } from './types';

export type LocalModel = 'base' | 'small';
/** Whisper (licence MIT), figé sur une version précise : la taille et l'empreinte sont contrôlées après le téléchargement. */
export const LOCAL: Record<LocalModel, { file: string; size: number; sha256: string; name: string; hint: string }> = {
  small: { file: 'ggml-small-q5_1.bin', size: 190085487, sha256: 'ae85e4a935d7a567bd102fe55afc16bb595bdb618e11b2fc7591bc08120411bb', name: 'Précise', hint: 'Recommandée pour le français.' },
  base: { file: 'ggml-base-q5_1.bin', size: 59707625, sha256: '422f1ae452ade6f30a004d7e5c6a43195e4433bc370bf23fac9cc591f01a8898', name: 'Légère', hint: 'Plus rapide, mais davantage d’erreurs en français.' },
};
export const LOCAL_URL = 'https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/';

/** Services qui savent écouter. « chat » : le son est envoyé à un modèle qui comprend l'audio. */
const HEARS: Record<string, { how: 'file' | 'chat'; model?: string; prefer?: RegExp }> = {
  openai: { how: 'file', model: 'whisper-1' }, groq: { how: 'file', model: 'whisper-large-v3-turbo' }, mistral: { how: 'file', model: 'voxtral-mini-latest' }, together: { how: 'file', model: 'openai/whisper-large-v3' },
  gemini: { how: 'chat', prefer: /^gemini-[\d.]+-flash$|^gemini-flash-latest$/ }, openrouter: { how: 'chat', prefer: /google\/gemini-[\d.]+-flash$/ },
};
export type Listener = { providerId: string; name: string; model: string; how: 'file' | 'chat' };
type P = Pick<Provider, 'id' | 'name' | 'baseUrl' | 'models' | 'hasKey'> & { service?: string };
const idOf = (p: P) => p.service ?? serviceOf(p)?.id;
/** Service capable de transcrire, avec le modèle à utiliser. */
export function listener(p: P): Listener | undefined {
  const h = HEARS[idOf(p) ?? '']; if (!h || !p.hasKey) return;
  const model = h.model ?? (p.models.find(m => h.prefer!.test(m.id)) ?? p.models.find(m => m.audio && !m.id.endsWith(':free')) ?? p.models.find(m => m.audio))?.id;
  return model ? { providerId: p.id, name: p.name, model, how: h.how } : undefined;
}
export const howOf = (p: P): 'file' | 'chat' => HEARS[idOf(p) ?? '']?.how ?? 'file';
/** Le modèle de discussion choisi comprend-il directement l'audio ? Le doute compte comme un non. */
export const modelHears = (p: P | undefined, m: ModelInfo | undefined) => !!m && (m.audio === true || (!!p && idOf(p) === 'gemini' && /^gemini-/.test(m.id)));

export const RATE = 16000;
/** Temps accordé à une transcription, en secondes : 2 minutes par tranche de 30 secondes de son. */
export const patience = (audio: number) => Math.max(1, Math.ceil(audio / 30)) * 120;
/** Partie du calcul à faire (1500 : 30 secondes). Un ordinateur lent n'a pas à calculer 30 secondes pour une phrase courte. */
export const span = (audio: number, slow: boolean) => { const n = Math.ceil((audio * 50 + 128) / 64) * 64; return slow && n < 1400 ? Math.max(768, n) : 1500; };
/** Fils de calcul : tous les cœurs sauf un, sans jamais saturer un petit processeur. */
export const threads = (n: number) => Math.min(8, Math.max(Math.min(2, n), Math.round(n * 0.75)));
/** Fichier WAV mono 16 bits, lisible par tous les moteurs. */
export function wav(pcm: Int16Array, rate = RATE): Uint8Array<ArrayBuffer> {
  const b = new ArrayBuffer(44 + pcm.length * 2), v = new DataView(b), s = (o: number, t: string) => { for (let i = 0; i < t.length; i++) v.setUint8(o + i, t.charCodeAt(i)); };
  s(0, 'RIFF'); v.setUint32(4, 36 + pcm.length * 2, true); s(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); s(36, 'data'); v.setUint32(40, pcm.length * 2, true);
  new Int16Array(b, 44).set(pcm); return new Uint8Array(b);
}
export const rms = (p: Int16Array, a = 0, b = p.length) => { let s = 0; for (let i = a; i < b; i++) s += p[i] * p[i]; return b > a ? Math.sqrt(s / (b - a)) / 32768 : 0; };
/** Découpe un long son aux endroits les plus calmes, pour ne jamais couper un mot. */
export function pieces(pcm: Int16Array, max = 60 * RATE): [number, number][] {
  const out: [number, number][] = [], win = RATE / 10; let a = 0;
  while (pcm.length - a > max) { let cut = a + max, low = Infinity; for (let i = a + Math.floor(max * 0.7); i + win <= a + max; i += win) { const e = rms(pcm, i, i + win); if (e < low) { low = e; cut = i + (win >> 1); } } out.push([a, cut]); a = cut; }
  if (pcm.length > a) out.push([a, pcm.length]); return out;
}

/** Repère les phrases pendant la dictée : une pause assez longue après de la voix termine un morceau. */
export class Phrases {
  private noise = 0.004; private talk = 0; private quiet = 0; private from = 0; private pos = 0; spoke = false;
  /** À appeler toutes les 100 ms environ. Renvoie les bornes d'une phrase terminée. */
  feed(level: number, samples: number): [number, number] | undefined {
    this.pos += samples; const voice = level > Math.max(0.006, this.noise * 2.6);
    if (voice) { this.talk += samples; this.quiet = 0; this.spoke = true; } else { this.quiet += samples; this.noise = this.noise * 0.95 + Math.min(level, 0.03) * 0.05; }
    if (this.talk < RATE * 0.25) { if (!voice && this.quiet > RATE * 0.6) { this.talk = 0; this.from = Math.max(this.from, this.pos - Math.floor(RATE * 0.5)); } return; }
    if (this.quiet > RATE * 0.85 || this.pos - this.from > RATE * 26) return this.cut();
  }
  /** Fin de la dictée : ce qui reste, s'il contient de la voix. */
  end(): [number, number] | undefined { return this.talk >= RATE * 0.15 ? this.cut() : undefined; }
  private cut(): [number, number] { const r: [number, number] = [this.from, this.pos]; this.from = this.pos; this.talk = this.quiet = 0; return r; }
}
