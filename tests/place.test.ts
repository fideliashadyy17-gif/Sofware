import { expect, test } from 'vitest';
import { fit, type Box } from '../src/shared/place';

/** Écran 1920 × 1080 selon l'échelle de Windows, barre des tâches comprise. */
const screen = (k: number): Box => ({ x: 0, y: 0, width: Math.floor(1920 / k), height: Math.floor(1080 / k) - 48 });
const whole = (a: Box, r: Box) => r.x >= a.x && r.y >= a.y && r.x + r.width <= a.x + a.width && r.y + r.height <= a.y + a.height;

test('mini-fenêtre : immobile et entière, à toutes les échelles', () => {
  for (const k of [1, 1.25, 1.5, 1.75, 2]) {
    const a = screen(k), low = fit(a, undefined, 168, false), tall = fit(a, undefined, 600, true); expect(whole(a, low) && whole(a, tall)).toBe(true);
    expect([tall.x, tall.y, tall.width]).toEqual([low.x, low.y, low.width]); expect(fit(a, undefined, 168, false)).toEqual(low);
    const p = { x: 40, y: 60, width: 700 }; for (const h of [168, 210, 260]) expect(fit(a, p, h, false)).toEqual({ x: 40, y: 60, width: 700, height: h }); expect(fit(a, p, 600, true)).toMatchObject({ x: 40, y: 60 });
    for (const q of [{ x: -900, y: -500, width: 640 }, { x: 5000, y: 4000, width: 640 }, { x: 300, y: a.height - 60, width: 3000 }]) for (const t of [true, false]) expect(whole(a, fit(a, q, t ? 600 : 168, t))).toBe(true);
  }
});
test('mini-fenêtre : la taille choisie est gardée, sans cacher la zone de saisie', () => {
  const a = screen(1), p = { x: 100, y: 100, width: 800, tall: 420, low: 200 };
  expect(fit(a, p, 600, true)).toEqual({ x: 100, y: 100, width: 800, height: 420 }); expect(fit(a, p, 168, false).height).toBe(200); expect(fit(a, p, 260, false).height).toBe(260);
  // Second écran à gauche, puis débranché : la fenêtre revient sur l'écran restant.
  expect(whole(a, fit(a, { x: -1500, y: 300, width: 640 }, 600, true))).toBe(true);
});
