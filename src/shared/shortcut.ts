/** Raccourci global de la mini-fenêtre : lecture du clavier, règles et affichage. */
export const MINI = { on: true, shortcut: 'Control+Alt+Space' };
export interface Press { ctrlKey: boolean; altKey: boolean; shiftKey: boolean; metaKey?: boolean; key: string; code: string }

/** Combinaison au format d'Electron, ou rien si la touche principale manque encore. `char` : lettre réelle de la touche (AZERTY, QWERTY…). */
export function accelerator(e: Press, char?: string): string | undefined {
  if (e.metaKey) return undefined;
  const c = (char ?? (/^[a-z]$/i.test(e.key) ? e.key : /^Key([A-Z])$/.exec(e.code)?.[1] ?? '')).toUpperCase();
  const k = e.code === 'Space' ? 'Space' : /^(F([1-9]|1\d|2[0-4]))$/.test(e.code) ? e.code : /^Digit(\d)$/.exec(e.code)?.[1] ?? (/^[A-Z]$/.test(c) ? c : undefined);
  return k && [e.ctrlKey && 'Control', e.altKey && 'Alt', e.shiftKey && 'Shift', k].filter(Boolean).join('+');
}
/** Déjà pris dans Agent Studio, ou par Windows et les logiciels courants. */
const TAKEN = new Set(['Control+Shift+D', 'Control+Shift+P', 'Control+Shift+Space', 'Control+Shift+N', 'Control+Shift+T', 'Control+Shift+V', 'Control+Shift+S', 'Control+Shift+Z']);
/** Explique pourquoi une combinaison ne convient pas. */
export function problem(a: string): string | undefined {
  const p = a.split('+'), key = p.at(-1)!, mods = p.slice(0, -1);
  if (!/^([A-Z]|\d|F([1-9]|1\d|2[0-4])|Space)$/.test(key) || new Set(mods).size !== mods.length || mods.some(m => !['Control', 'Alt', 'Shift'].includes(m))) return 'Cette touche ne peut pas servir de raccourci.';
  if (mods.length < 2) return 'Gardez deux touches parmi Ctrl, Alt et Maj, puis appuyez sur une lettre.';
  if (TAKEN.has(a)) return 'Ce raccourci sert déjà ailleurs. Choisissez-en un autre.';
  return undefined;
}
const FR: Record<string, string> = { Control: 'Ctrl', Shift: 'Maj', Space: 'Espace' };
export const keysOf = (a: string) => a.split('+').map(k => FR[k] ?? k);
