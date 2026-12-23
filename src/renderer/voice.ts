import { call, onEvent } from './bridge';
import { attempt, fail, get, newSession, pause, resume, send, set, show, stop, toast, type Tab } from './store';
import { toBase64 } from './ui';

const norm = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z' ]/g, ' ').replace(/\s+/g, ' ').trim();
const TABS: [RegExp, Tab][] = [[/plan/, 'plan'], [/fichiers?/, 'files'], [/apercu/, 'preview'], [/documents?/, 'docs'], [/terminal/, 'terminal'], [/historique/, 'history']];
/** Ordres reconnus. La phrase entière doit correspondre, pour ne pas déclencher un ordre en dictant. */
export function voiceCommand(t: string): boolean {
  const n = norm(t);
  if (/^(arrete|arreter|arretez|stop|stoppe)( tout| la tache)?$/.test(n)) stop();
  else if (/^(pause|mets en pause|mettre en pause)$/.test(n)) pause();
  else if (/^(continue|continuer|continuez|reprends|reprendre)$/.test(n) && get().sessionId && get().pauses[get().sessionId!]) void resume();
  else if (/^(envoie|envoyer|envoyez)( le message)?$/.test(n)) void send();
  else if (/^(efface|effacer)( tout| le texte)?$/.test(n)) set({ draft: '' });
  else if (/^nouvelle (discussion|conversation)$/.test(n)) newSession();
  else { const x = /^(?:ouvre|ouvrir|affiche|afficher|montre|montrer) (?:le |la |les |l'|l )?(\w+)$/.exec(n), y = x && TABS.find(([r]) => r.test(x[1])); if (!y) return false; show(y[1]); }
  toast(`Commande vocale : ${t}`, 'ok'); return true;
}
const heard = (t: string) => { if (t && !voiceCommand(t)) set(s => ({ draft: (s.draft.trim() ? s.draft.trimEnd() + ' ' : '') + t })); };
onEvent((k, d: any) => { if (k !== 'voice') return; if (d.type === 'final') heard(d.text); if (d.type === 'error') toast(d.text, 'error'); if (d.type === 'error' || d.type === 'end') set({ listening: false }); });

let rec: MediaRecorder | undefined;
export async function toggleVoice() {
  const v = get().settings.voice;
  if (get().listening) { if (rec) rec.stop(); else void attempt(() => call('voice.stop')); set({ listening: false }); return; }
  if (v.engine === 'windows') { set({ listening: true }); try { await call('voice.start'); } catch (e) { set({ listening: false }); fail(e); } return; }
  if (!v.providerId) { toast('Choisissez un service de transcription.', 'error'); set({ settingsTab: 'voice' }); return; }
  try {
    const st = await navigator.mediaDevices.getUserMedia({ audio: true }), parts: Blob[] = []; rec = new MediaRecorder(st); rec.ondataavailable = e => parts.push(e.data);
    rec.onstop = async () => { st.getTracks().forEach(t => t.stop()); const type = rec!.mimeType; rec = undefined; const b = new Blob(parts, { type }); if (b.size < 1500) return; const t = await attempt(async () => call('voice.transcribe', await toBase64(b), type)); if (t) heard(t); };
    rec.start(); set({ listening: true });
  } catch { toast('Microphone inaccessible.', 'error', 'Autorisez le microphone dans Paramètres Windows › Confidentialité.'); }
}
