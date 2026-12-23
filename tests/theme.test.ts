import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
const css = readFileSync('src/renderer/styles.css', 'utf8'), hex = (c: string) => (c.length === 4 ? '#' + [...c.slice(1)].map(x => x + x).join('') : c), lum = (c: string) => { const [r, g, b] = [1, 3, 5].map(i => parseInt(hex(c).slice(i, i + 2), 16) / 255).map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
it('les cinq thèmes, clairs et sombres, restent lisibles', () => {
  const l = [...css.matchAll(/\[data-theme=(\w+)\]\{color-scheme:(\w+);([^}]+)\}/g)]; expect(l.map(m => m[1]).sort()).toEqual(['ardoise', 'cahier', 'grenat', 'nuit', 'sousbois']); expect(l.filter(m => m[2] === 'dark').length).toBe(2);
  for (const [, name, , body] of l) { const v = Object.fromEntries(body.split(';').map(x => x.slice(2).split(':'))); for (const [fg, bg] of [['ink', 'bg'], ['ink2', 'bg'], ['ink3', 'bg'], ['ink3', 'side'], ['ink3', 'raise'], ['ink2', 'hover'], ['ink2', 'side'], ['accent', 'bg'], ['accent', 'raise'], ['on-accent', 'accent'], ['ok', 'bg'], ['warn', 'bg'], ['bad', 'bg'], ['ink3', 'hover'], ['ink', 'select']]) expect(ratio(v[fg], v[bg]), `${name} : ${fg} sur ${bg}`).toBeGreaterThanOrEqual(4.5); }
});
