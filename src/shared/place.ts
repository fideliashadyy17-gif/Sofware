/** Place de la mini-fenêtre, sans Electron : un calcul pur, qui donne toujours le même résultat pour les mêmes données. */
export interface Box { x: number; y: number; width: number; height: number }
/** Choix de l'utilisateur. `tall` et `low` : hauteurs qu'il a données, avec et sans conversation. */
export interface Place { x: number; y: number; width: number; tall?: number; low?: number }
export const MINI_W = 640, MIN_W = 460, MIN_H = 130, TALL = 600;
const between = (v: number, a: number, b: number) => Math.round(Math.max(a, Math.min(v, Math.max(a, b))));
/** Le coin haut gauche ne bouge pas quand le contenu change : la hauteur s'adapte à la place libre dessous. S'il n'y en a vraiment pas assez, la fenêtre remonte juste ce qu'il faut. */
export function fit(a: Box, p: Place | undefined, want: number, tall: boolean): Box {
  const width = between(p?.width ?? MINI_W, Math.min(MIN_W, a.width), a.width), own = tall ? p?.tall : p?.low;
  const h = between(own ? (tall ? own : Math.max(own, want)) : want, MIN_H, a.height), y0 = p?.y ?? a.y + Math.max(8, Math.min(a.height * 0.16, (a.height - TALL) / 2));
  const x = between(p?.x ?? a.x + (a.width - width) / 2, a.x, a.x + a.width - width), y1 = between(y0, a.y, a.y + a.height - Math.min(h, own ?? 320));
  return { x, y: y1, width, height: Math.floor(Math.min(h, a.y + a.height - y1)) };
}
