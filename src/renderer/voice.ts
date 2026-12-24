import { Phrases, RATE } from '../shared/speech';
import { MediaError, mediaError, mediaFail, Mic, toWav } from './audio';
import { call } from './bridge';
import { fail, get, newSession, pause, resume, send, set, show, stop, toast, type Tab } from './store';
import { toBase64 } from './ui';

const norm = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’‘]/g, "'").replace(/[^a-z' ]/g, ' ').replace(/\s+/g, ' ').trim();
const TABS: [RegExp, Tab][] = [[/plan/, 'plan'], [/fichiers?|files/, 'files'], [/apercu|preview/, 'preview'], [/documents?/, 'docs'], [/terminal/, 'terminal'], [/historique|history/, 'history'], [/banque|bank/, 'bank']];
/** Ordres reconnus. La phrase entière doit correspondre, pour ne pas déclencher un ordre en dictant. */
export function voiceCommand(t: string): boolean {
  const n = norm(t);
  if (/^(arrete|arreter|arretez|stop|stoppe)( tout| la tache)?$/.test(n)) stop();
  else if (/^(pause|mets en pause|mettre en pause)$/.test(n)) pause();
  else if (/^(continue|continuer|continuez|reprends|reprendre)$/.test(n) && get().sessionId && get().pauses[get().sessionId!]) void resume();
  else if (/^(envoie|envoyer|envoyez|send)( le message)?$/.test(n)) void send();
  else if (/^(efface|effacer|clear)( tout| le texte)?$/.test(n)) set({ draft: '' });
  else if (/^(nouvelle (discussion|conversation)|new chat)$/.test(n)) newSession();
  else { const x = /^(?:ouvre|ouvrir|affiche|afficher|montre|montrer|open|show) (?:le |la |les |the |l'|l )?(\w+)$/.exec(n), y = x && TABS.find(([r]) => r.test(x[1])); if (!y) return false; show(y[1]); }
  toast(`Commande vocale : ${t}`, 'ok'); return true;
}
export const addSpeech = (t: string) => set(s => ({ draft: (s.draft.trim() ? s.draft.trimEnd() + ' ' : '') + t }));
const heard = (t: string) => { if (t && !voiceCommand(t)) addSpeech(t); };

let mic: Mic | undefined, phrases = new Phrases(), run = 0;
/** Phrases à transcrire, travail en cours, début de la phrase en cours, et première phrase en échec. */
let jobs: [number, number][] = [], work: Promise<void> | undefined, now: number | undefined, broken: { from: number; e: any } | undefined;
export const dictationMic = () => mic;
const patch = (x: Partial<NonNullable<ReturnType<typeof get>['dictation']>>) => set(s => ({ dictation: s.dictation && { ...s.dictation, ...x } }));
const SHORT = RATE * 2.8, LONG = RATE * 28;
function queue(m: Mic, r: [number, number], id: number) { jobs.push(r); if (broken) return; patch({ pending: jobs.length + (now === undefined ? 0 : 1) }); work ??= drain(m, id); }
async function drain(m: Mic, id: number) {
  while (id === run && jobs.length && !broken) {
    let [a, b] = jobs.shift()!;
    // Ordinateur lent : les phrases en attente sont lues ensemble. Une phrase courte reste seule, car ce peut être un ordre.
    while (jobs.length && b - a > SHORT && jobs[0][1] - jobs[0][0] > SHORT && jobs[0][1] - a <= LONG) b = jobs.shift()![1];
    now = a; patch({ pending: jobs.length + 1 });
    try { const t = await call('speech.transcribe', await toBase64(toWav(m.slice(Math.max(0, a - RATE / 5), b))), get().settings.voice.lang); if (id === run) heard(t); }
    // Rien n'est perdu : l'enregistrement continue, puis s'ouvre pour l'écouter ou réessayer.
    catch (e) { if (id === run) { broken = { from: a, e }; patch({ failed: true }); } }
    if (id === run) now = undefined;
  }
  if (id === run) { work = undefined; patch({ pending: 0 }); }
}
/** Ouvre ce qui n'a pas encore été transcrit. Le texte déjà reconnu reste dans la zone de saisie. */
function keep(m: Mic, from: number, e?: any) {
  run++; jobs = []; work = undefined; now = undefined; broken = undefined; m.close(); mic = undefined;
  set({ dictation: null, audio: { state: 'review', name: 'Dictée', pcm: m.slice(Math.max(0, from - RATE / 5)), dictated: true, ...(e ? { error: { message: String(e?.message ?? e), hint: e?.hint, code: e?.code } } : {}) } });
}
export async function startVoice() {
  if (get().dictation) return; const id = ++run; phrases = new Phrases(); jobs = []; work = undefined; now = undefined; broken = undefined; set({ dictation: { phase: 'starting', pending: 0, silent: false, device: '' } });
  try {
    const st = await call('speech.state'); if (id !== run) return; if (!st.ready) { set({ dictation: null, speechSetup: true }); return; }
    const m = await Mic.open({ onBlock: (m, l, n) => { const p = phrases.feed(l, n); if (p) queue(m, p, id); const quiet = m.seconds > 3 && m.top < 0.0015; if (quiet !== get().dictation?.silent) patch({ silent: quiet }); }, onLost: () => { toast('Le micro a été débranché.', 'error', 'Ce que vous avez déjà dit est conservé.'); void finishVoice(); } });
    if (id !== run) return m.close(); mic = m; patch({ phase: 'on', device: m.name });
  } catch (e: any) { if (id !== run) return; set({ dictation: null }); if (e instanceof MediaError) mediaFail(e); else fail(e); }
}
export async function finishVoice() {
  const m = mic, id = run; if (!m || get().dictation?.phase !== 'on') return; patch({ phase: 'finishing' });
  // Les derniers sons prononcés avant le clic arrivent encore pendant un court instant.
  await new Promise(r => setTimeout(r, 180)); if (id !== run) return; const last = phrases.end(); if (last) queue(m, last, id); m.close(); await work; if (id !== run) return; const bad = broken as { from: number; e: any } | undefined; if (bad) return keep(m, bad.from, bad.e); mic = undefined; run++; set({ dictation: null });
  if (!phrases.spoke && m.top < 0.0015 && ['denied', 'restricted'].includes(await call('media.status', 'microphone').catch(() => ''))) mediaFail(await mediaError({ name: 'NotAllowedError' }, 'microphone'));
  else if (!phrases.spoke) toast(m.top < 0.0015 ? 'Aucun son reçu.' : 'Aucune parole entendue.', 'error', m.top < 0.0015 ? `« ${m.name || 'Le micro'} » est peut-être coupé. Essayez-le dans Réglages › Voix.` : 'Rapprochez-vous du micro et parlez un peu plus fort.', undefined, { label: 'Essayer mon micro', run: () => set({ settingsTab: 'voice' }) });
  document.querySelector<HTMLTextAreaElement>('#composer')?.focus();
}
/** Arrête l'attente sans rien perdre. */
export function interruptVoice() { const m = mic; if (!m || get().dictation?.phase !== 'finishing') return; keep(m, now ?? jobs[0]?.[0] ?? 0); void call('speech.cancel').catch(() => {}); }
export function cancelVoice() { run++; mic?.close(); mic = undefined; void call('speech.cancel').catch(() => {}); set({ dictation: null }); }
export const toggleVoice = async () => { const d = get().dictation; if (!d) return startVoice(); if (d.phase === 'on') return finishVoice(); if (d.phase === 'starting') cancelVoice(); };
