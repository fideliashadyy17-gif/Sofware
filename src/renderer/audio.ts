/** Une seule façon de capter la voix, pour la dictée, l'enregistrement et l'essai du micro. */
import { pieces, RATE, rms, wav } from '../shared/speech';
import { call } from './bridge';
import { get, set, toast } from './store';
import { toBase64 } from './ui';
import worklet from './capture.worklet.js?url&no-inline';

export class MediaError extends Error { constructor(message: string, public hint: string, public open?: 'microphone' | 'camera' | 'sound') { super(message); } }
const W = { microphone: { un: 'micro', le: 'Le micro', acc: 'au micro' }, camera: { un: 'caméra', le: 'La caméra', acc: 'à la caméra' } };
/** Traduit un refus de Windows ou du matériel en explication utile. */
export async function mediaError(e: any, kind: 'microphone' | 'camera'): Promise<MediaError> {
  if (e instanceof MediaError) return e; const w = W[kind], status = await call('media.status', kind).catch(() => '');
  if (['denied', 'restricted'].includes(status) || e?.name === 'NotAllowedError' || e?.name === 'SecurityError') return new MediaError(`Windows bloque l’accès ${w.acc}.`, `Dans les paramètres, activez « Accès ${w.acc} » et « Autoriser les applications de bureau », puis réessayez.`, kind);
  if (e?.name === 'NotFoundError' || e?.name === 'OverconstrainedError') return new MediaError(kind === 'microphone' ? 'Aucun micro détecté.' : 'Aucune caméra détectée.', kind === 'microphone' ? 'Branchez un micro ou un casque, puis réessayez. S’il est branché, vérifiez qu’il est activé dans les paramètres de son.' : 'Branchez une caméra, ou retirez le cache de celle de l’ordinateur.', kind === 'microphone' ? 'sound' : 'camera');
  return new MediaError(`${w.le} ne répond pas.`, `Un autre logiciel l’utilise peut-être (Teams, Zoom, WhatsApp). Fermez-le, puis réessayez.`, kind === 'microphone' ? 'sound' : 'camera');
}
export const mediaFail = (e: MediaError) => toast(e.message, 'error', e.hint, undefined, e.open && { label: 'Ouvrir les paramètres Windows', run: () => void call('media.settings', e.open!).catch(() => {}) });

export class Mic {
  /** Niveau du dernier bloc et plus fort niveau reçu, de 0 à 1. */
  level = 0; top = 0; samples = 0; paused = false; name = ''; private blocks: Int16Array[] = []; levels: number[] = [];
  private constructor(private stream: MediaStream, private ctx: AudioContext) {}
  static async open(o: { onBlock?: (m: Mic, level: number, n: number) => void; onLost?: (m: Mic) => void } = {}): Promise<Mic> {
    const id = get().settings.voice.mic; let stream: MediaStream, ctx: AudioContext | undefined;
    try {
      if (!navigator.mediaDevices) throw new Error('indisponible');
      const ask = navigator.mediaDevices.getUserMedia({ audio: { ...(id ? { deviceId: { ideal: id } } : {}), channelCount: 1, noiseSuppression: true, autoGainControl: true, echoCancellation: false } }); let late = false;
      // Un pilote bloqué ne répond parfois jamais : on n'attend pas indéfiniment, et un micro ouvert trop tard est aussitôt refermé.
      stream = await new Promise<MediaStream>((r, j) => { const t = setTimeout(() => { late = true; j(new Error('délai')); }, 20_000); ask.then(s => { clearTimeout(t); if (late) s.getTracks().forEach(x => x.stop()); else r(s); }, e => { clearTimeout(t); j(e); }); });
    } catch (e) { throw await mediaError(e, 'microphone'); }
    try {
      ctx = new AudioContext({ sampleRate: RATE }); await ctx.audioWorklet.addModule(worklet); const m = new Mic(stream, ctx), n = new AudioWorkletNode(ctx, 'capture', { numberOfInputs: 1, numberOfOutputs: 0 }), t = stream.getAudioTracks()[0]; m.name = t.label.replace(/\s*\([\da-f]{4}:[\da-f]{4}\)$/i, '');
      n.port.onmessage = e => { if (m.paused) { m.level = 0; return; } const b = e.data as Int16Array, l = rms(b); m.level = l; m.top = Math.max(m.top, l); m.blocks.push(b); m.samples += b.length; m.levels.push(l); o.onBlock?.(m, l, b.length); };
      ctx.createMediaStreamSource(stream).connect(n); t.addEventListener('ended', () => o.onLost?.(m)); if (ctx.state === 'suspended') await ctx.resume(); return m;
    } catch (e) { stream.getTracks().forEach(t => t.stop()); void ctx?.close(); throw await mediaError(e, 'microphone'); }
  }
  slice(a = 0, b = this.samples) { const out = new Int16Array(Math.max(0, b - a)); let p = 0; for (const x of this.blocks) { const s = Math.max(a, p), e = Math.min(b, p + x.length); if (e > s) out.set(x.subarray(s - p, e - p), s - a); p += x.length; if (p >= b) break; } return out; }
  get seconds() { return this.samples / RATE; }
  close() { this.stream.getTracks().forEach(t => t.stop()); void this.ctx.close().catch(() => {}); this.level = 0; }
}
export const toWav = (pcm: Int16Array) => new Blob([wav(pcm)], { type: 'audio/wav' });
export const clock = (s: number) => { const t = Math.floor(s), h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60; return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(t % 60).padStart(2, '0')}`; };
/** Lit un fichier audio du disque et le ramène au format commun. */
export async function decode(f: File): Promise<Int16Array> {
  if (f.size > 400_000_000) throw new MediaError('Cet audio est trop lourd.', '400 Mo au maximum.'); const c = new OfflineAudioContext(1, 1, RATE); let b: AudioBuffer;
  try { b = await c.decodeAudioData(await f.arrayBuffer()); } catch { throw new MediaError(`« ${f.name} » n’est pas un audio lisible.`, 'Formats acceptés : MP3, M4A, WAV, OGG, FLAC et WebM.'); }
  const n = b.numberOfChannels, ch = Array.from({ length: n }, (_, i) => b.getChannelData(i)), out = new Int16Array(b.length); for (let i = 0; i < out.length; i++) { let v = 0; for (let k = 0; k < n; k++) v += ch[k][i]; v = Math.max(-1, Math.min(1, v / n)); out[i] = v * 32767; } return out;
}
export const isAudio = (f: File) => /^audio\//.test(f.type) || /\.(mp3|m4a|wav|ogg|oga|opus|flac|aac|wma|weba|amr)$/i.test(f.name);

/** Transcrit un enregistrement morceau par morceau. `stop.on` l'interrompt sans perdre ce qui est déjà lu ; `at` permet de reprendre après une erreur. */
export async function transcribe(pcm: Int16Array, lang: string, on: (done: number, text: string) => void, stop: { on: boolean }, at = { i: 0, text: '' }): Promise<string> {
  const parts = pieces(pcm); on(at.i / parts.length, at.text);
  for (let i = at.i; i < parts.length && !stop.on; i++) { const [a, b] = parts[i], x = pcm.subarray(a, b); const t = rms(x) < 0.0005 ? '' : await call('speech.transcribe', await toBase64(toWav(x)), lang); if (t) at.text += (at.text ? '\n' : '') + t; at.i = i + 1; on(at.i / parts.length, at.text); } return at.text;
}
/** Ouvre la fenêtre audio sur un fichier importé. */
export async function importAudio(f: File) { set({ audio: { state: 'reading', name: f.name } }); try { const pcm = await decode(f); if (get().audio?.state === 'reading') set({ audio: { state: 'review', name: f.name, pcm } }); } catch (e: any) { set({ audio: null }); mediaFail(e instanceof MediaError ? e : new MediaError('Audio illisible.', String(e?.message ?? e))); } }
