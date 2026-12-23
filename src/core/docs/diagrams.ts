import { compile } from 'mathjs/number';
import type { Diagram } from '../../shared/types';
import { StudioError } from '../util';
import { esc } from './md';

const FONT = 'font-family="Hanken, Segoe UI, Arial, sans-serif"', INK = '#1c2733', GRID = '#dfe5ea';
export const palette = (accent: string) => [accent, '#c2543d', '#2f7d5b', '#8a5a9e', '#b5851a', '#3b7ea1'];
const f = (n: number) => String(Math.round(n * 100) / 100);
const txt = (x: number, y: number, s: string, o = '') => `<text x="${f(x)}" y="${f(y)}" ${FONT} font-size="13" fill="${INK}" ${o}>${esc(s)}</text>`;
const halo = 'stroke="#fff" stroke-width="4" paint-order="stroke" stroke-linejoin="round"';

export function niceStep(span: number, n = 8) { const r = span / n, p = 10 ** Math.floor(Math.log10(r)); return [1, 2, 5, 10].map(k => k * p).find(k => k >= r - 1e-12)!; }
const ticks = (a: number, b: number) => { const s = niceStep(b - a), o: number[] = []; for (let v = Math.ceil(a / s - 1e-9) * s; v <= b + 1e-9; v += s) o.push(Math.abs(v) < 1e-9 ? 0 : +v.toPrecision(10)); return o; };
const wrap = (w: number, h: number, body: string) => ({ svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${f(w)} ${f(h)}" width="${f(w)}" height="${f(h)}">${body}</svg>`, width: w, height: h });
const num = (s: unknown, what: string): number => { const n = Number(s); if (!Number.isFinite(n)) throw new StudioError('diagram', `Diagramme : ${what} n’est pas un nombre.`); return n; };

export function sanitizeSvg(svg: string) {
  const m = /<svg[\s\S]*<\/svg>/i.exec(svg); if (!m) throw new StudioError('diagram', 'Le SVG fourni n’est pas valide.');
  let s = m[0].replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|foreignObject|iframe|object|embed|style|animate|set|animateTransform|image)\b[\s\S]*?(<\/\1>|\/>)/gi, '')
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '').replace(/\s(xlink:)?href\s*=\s*("(?!#)[^"]*"|'(?!#)[^']*'|[^\s"'>#][^\s>]*)/gi, '').replace(/url\(\s*["']?(?!#)[^)]*\)/gi, 'none');
  if (/<(script|foreignObject)/i.test(s)) throw new StudioError('diagram', 'Le SVG contient des éléments interdits.');
  if (!/xmlns=/.test(s)) s = s.replace(/<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  const vb = /viewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(s);
  const w = Number(vb?.[1] ?? /\swidth\s*=\s*["']?([\d.]+)/i.exec(s)?.[1] ?? 480), h = Number(vb?.[2] ?? /\sheight\s*=\s*["']?([\d.]+)/i.exec(s)?.[1] ?? 320);
  if (!vb) s = s.replace(/<svg/i, `<svg viewBox="0 0 ${w} ${h}"`);
  s = s.replace(/<svg([^>]*)>/i, (_, a) => `<svg${a.replace(/\s(width|height)\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')} width="${w}" height="${h}">`);
  return { svg: s, width: w, height: h };
}

export function drawDiagram(d: Diagram, accent: string): { svg: string; width: number; height: number } {
  const col = palette(accent);
  switch (d.type) {
    case 'svg': return sanitizeSvg(d.svg);
    case 'plot': {
      const [x0, x1] = d.xRange.map(v => num(v, 'xRange')), [y0, y1] = d.yRange.map(v => num(v, 'yRange'));
      if (!(x1 > x0 && y1 > y0)) throw new StudioError('diagram', 'Courbe : les intervalles des axes sont inversés ou vides.');
      const W = 560, H = 380, l = 46, r = 26, t = 24, b = 38, X = (x: number) => l + ((x - x0) / (x1 - x0)) * (W - l - r), Y = (y: number) => H - b - ((y - y0) / (y1 - y0)) * (H - t - b);
      const ax = Math.min(Math.max(0, x0), x1), ay = Math.min(Math.max(0, y0), y1); let s = `<defs><clipPath id="dg-clip"><rect x="${l}" y="${t}" width="${W - l - r}" height="${H - t - b}"/></clipPath></defs>`;
      for (const v of ticks(x0, x1)) s += `<path d="M${f(X(v))} ${t}V${H - b}" stroke="${GRID}"/>` + (v === 0 && ay === 0 ? '' : txt(X(v), Math.min(Y(ay) + 17, H - b + 17), String(v), `text-anchor="middle" ${halo}`));
      for (const v of ticks(y0, y1)) s += `<path d="M${l} ${f(Y(v))}H${W - r}" stroke="${GRID}"/>` + (v === 0 && ax === 0 ? '' : txt(Math.max(X(ax) - 7, l - 7), Y(v) + 4, String(v), `text-anchor="end" ${halo}`));
      if (ax === 0 && ay === 0) s += txt(X(0) - 7, Y(0) + 17, '0', `text-anchor="end" ${halo}`);
      s += `<path d="M${l} ${f(Y(ay))}H${W - r + 12}l-7 -4m7 4l-7 4M${f(X(ax))} ${H - b}V${t - 12}l-4 7m4 -7l4 7" stroke="${INK}" stroke-width="1.4" fill="none"/>`;
      (d.functions ?? []).forEach((fn, i) => {
        let node; try { node = compile(fn.expr.replace(/\*\*/g, '^').replace(/^\s*(y|\w\(x\))\s*=/, '')); } catch { throw new StudioError('diagram', `Fonction illisible : « ${fn.expr} ».`); }
        let path = '', pen = false, last: [number, number] | undefined, py = NaN;
        for (let k = 0; k <= 600; k++) {
          const x = x0 + ((x1 - x0) * k) / 600; let y: number;
          try { y = Number(node.evaluate({ x })); } catch (e: any) { throw new StudioError('diagram', `Fonction « ${fn.expr} » : ${e.message}`); }
          if (!Number.isFinite(y) || (pen && Math.abs(y - py) > (y1 - y0) * 1.5)) { pen = false; py = y; continue; }
          const cy = Math.max(y0 - (y1 - y0), Math.min(y1 + (y1 - y0), y));
          path += `${pen ? 'L' : 'M'}${f(X(x))} ${f(Y(cy))}`; pen = true; py = y; if (y >= y0 && y <= y1) last = [X(x), Y(y)];
        }
        s += `<path d="${path}" clip-path="url(#dg-clip)" fill="none" stroke="${col[i % 6]}" stroke-width="2.4" stroke-linejoin="round"/>`;
        if (fn.label && last) s += txt(Math.min(last[0], W - r - 4) - 12, Math.max(last[1] - 12, t + 16), fn.label, `text-anchor="end" font-weight="700" font-style="italic" style="fill:${col[i % 6]};font-size:17px" ${halo}`);
      });
      for (const p of d.points ?? []) s += `<circle cx="${f(X(num(p.x, 'x')))}" cy="${f(Y(num(p.y, 'y')))}" r="4" fill="${col[1]}" stroke="#fff" stroke-width="1.5"/>` + (p.label ? txt(X(p.x) + 8, Y(p.y) - 8, p.label, `font-weight="600" ${halo}`) : '');
      if (d.xLabel) s += txt(W - r, H - 4, d.xLabel, 'text-anchor="end" font-style="italic"'); if (d.yLabel) s += txt(X(ax) + 10, t - 9, d.yLabel, 'font-style="italic"');
      return wrap(W, H, s);
    }
    case 'bar': case 'line': {
      const vals = d.series.flatMap(s => s.values.map(v => num(v, 'une valeur'))); if (!vals.length || !d.labels.length) throw new StudioError('diagram', 'Graphique sans donnée.');
      const W = 560, H = 340, l = 52, r = 16, t = 34, b = 46, lo = Math.min(0, ...vals), hiRaw = Math.max(0, ...vals), step = niceStep(hiRaw - lo || 1, 6), hi = Math.max(step, Math.ceil(hiRaw / step - 1e-9) * step);
      const Y = (v: number) => H - b - ((v - lo) / (hi - lo)) * (H - t - b), band = (W - l - r) / d.labels.length; let s = '';
      for (const v of ticks(lo, hi)) s += `<path d="M${l} ${f(Y(v))}H${W - r}" stroke="${v === 0 ? INK : GRID}"/>` + txt(l - 8, Y(v) + 4, String(v), 'text-anchor="end"');
      const max = Math.max(4, Math.floor(band / 7)); d.labels.forEach((x, i) => { s += txt(l + band * (i + 0.5), H - b + 18, String(x).length > max ? String(x).slice(0, max - 1) + '…' : String(x), 'text-anchor="middle"'); });
      d.series.forEach((se, k) => {
        if (d.type === 'bar') { const w = Math.min(54, (band * 0.72) / d.series.length); se.values.forEach((v, i) => { const x = l + band * (i + 0.5) + (k - (d.series.length - 1) / 2) * w - w / 2, y = Y(Math.max(v, 0)); s += `<rect x="${f(x + 1)}" y="${f(y)}" width="${f(w - 2)}" height="${f(Math.abs(Y(v) - Y(0)))}" rx="2" fill="${col[k % 6]}"/>` + (w > 20 ? txt(x + w / 2, y - 5, String(v), 'text-anchor="middle" font-size="12"') : ''); }); }
        else { const p = se.values.map((v, i) => [l + band * (i + 0.5), Y(v)]); s += `<path d="M${p.map(q => q.map(f).join(' ')).join('L')}" fill="none" stroke="${col[k % 6]}" stroke-width="2.4"/>` + p.map(q => `<circle cx="${f(q[0])}" cy="${f(q[1])}" r="4" fill="#fff" stroke="${col[k % 6]}" stroke-width="2.4"/>`).join(''); }
      });
      if (d.series.some(x => x.name) && (d.series.length > 1)) { let x = l; d.series.forEach((se, k) => { s += `<rect x="${x}" y="6" width="11" height="11" rx="2" fill="${col[k % 6]}"/>` + txt(x + 17, 16, se.name ?? ''); x += 34 + (se.name ?? '').length * 7.2; }); }
      else if (d.yLabel) s += txt(l - 40, 16, d.yLabel, 'font-style="italic"'); if (d.xLabel) s += txt(W - r, H - 6, d.xLabel, 'text-anchor="end" font-style="italic"');
      return wrap(W, H, s);
    }
    case 'pie': {
      const v = d.series[0]?.values.map(x => num(x, 'une valeur')) ?? [], tot = v.reduce((a, b) => a + b, 0); if (!(tot > 0) || v.some(x => x < 0)) throw new StudioError('diagram', 'Diagramme circulaire : les valeurs doivent être positives.');
      const H = Math.max(260, 40 + v.length * 26); let a = -Math.PI / 2, s = '';
      v.forEach((x, i) => { const w = (x / tot) * 2 * Math.PI, e = a + w, P = (t: number, R = 105) => `${f(130 + R * Math.cos(t))} ${f(H / 2 + R * Math.sin(t))}`; s += x === tot ? `<circle cx="130" cy="${H / 2}" r="105" fill="${col[i % 6]}"/>` : `<path d="M130 ${H / 2}L${P(a)}A105 105 0 ${w > Math.PI ? 1 : 0} 1 ${P(e)}Z" fill="${col[i % 6]}" stroke="#fff" stroke-width="2"/>`; const y = H / 2 - (v.length * 26) / 2 + i * 26 + 16; s += `<rect x="270" y="${y - 11}" width="13" height="13" rx="3" fill="${col[i % 6]}"/>` + txt(292, y, `${d.labels[i] ?? ''} — ${f((x / tot) * 100)} %`); a = e; });
      return wrap(520, H, s);
    }
    case 'geometry': {
      const P = d.points, need = (n: string) => { const p = P[n]; if (!p) throw new StudioError('diagram', `Figure : le point « ${n} » n’est pas défini.`); return p; };
      const xs: number[] = [], ys: number[] = []; for (const [x, y] of Object.values(P)) { xs.push(num(x, 'x')); ys.push(num(y, 'y')); }
      for (const c of d.circles ?? []) { const [x, y] = need(c.center); xs.push(x - c.radius, x + c.radius); ys.push(y - c.radius, y + c.radius); }
      if (!xs.length) throw new StudioError('diagram', 'Figure sans point.');
      const mx = Math.min(...xs), my = Math.min(...ys), w = Math.max(...xs) - mx || 1, h = Math.max(...ys) - my || 1, k = Math.min(400 / w, 280 / h), pad = 38, W = w * k + 2 * pad, H = h * k + 2 * pad;
      const X = (n: string): [number, number] => { const [x, y] = need(n); return [pad + (x - mx) * k, H - pad - (y - my) * k]; }, L = (a: string, b: string) => `M${X(a).map(f).join(' ')}L${X(b).map(f).join(' ')}`; let s = '';
      const cx = xs.reduce((a, b) => a + b, 0) / xs.length, cy = ys.reduce((a, b) => a + b, 0) / ys.length, C = [pad + (cx - mx) * k, H - pad - (cy - my) * k];
      for (const p of d.polygons ?? []) s += `<path d="M${p.map(n => X(n).map(f).join(' ')).join('L')}Z" fill="${accent}" fill-opacity=".08" stroke="${INK}" stroke-width="1.8" stroke-linejoin="round"/>`;
      for (const c of d.circles ?? []) { const [x, y] = X(c.center); s += `<circle cx="${f(x)}" cy="${f(y)}" r="${f(c.radius * k)}" fill="none" stroke="${accent}" stroke-width="1.8"/>` + (c.label ? txt(x + c.radius * k * 0.72, y - c.radius * k * 0.72 - 6, c.label, halo) : ''); }
      for (const [a, b] of d.segments ?? []) s += `<path d="${L(a, b)}" stroke="${INK}" stroke-width="1.8"/>`;
      const u = (a: number[], b: number[]) => { const n = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / n, (b[1] - a[1]) / n]; };
      for (const [a, v, b] of d.rightAngles ?? []) { const V = X(v), p = u(V, X(a)), q = u(V, X(b)), z = 13; s += `<path d="M${f(V[0] + p[0] * z)} ${f(V[1] + p[1] * z)}l${f(q[0] * z)} ${f(q[1] * z)}L${f(V[0] + q[0] * z)} ${f(V[1] + q[1] * z)}" fill="none" stroke="${INK}" stroke-width="1.3"/>`; }
      for (const g of d.angles ?? []) { const V = X(g.at[1]), p = u(V, X(g.at[0])), q = u(V, X(g.at[2])), z = 26, cr = p[0] * q[1] - p[1] * q[0], m = [p[0] + q[0], p[1] + q[1]], mn = Math.hypot(m[0], m[1]) || 1; s += `<path d="M${f(V[0] + p[0] * z)} ${f(V[1] + p[1] * z)}A${z} ${z} 0 0 ${cr > 0 ? 1 : 0} ${f(V[0] + q[0] * z)} ${f(V[1] + q[1] * z)}" fill="none" stroke="${col[1]}" stroke-width="1.6"/>` + txt(V[0] + (m[0] / mn) * 44, V[1] + (m[1] / mn) * 44 + 4, g.label, `text-anchor="middle" ${halo}`); }
      for (const [a, b, lab] of d.segments ?? []) if (lab) { const A = X(a), B = X(b), m = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2]; let n = [-(B[1] - A[1]), B[0] - A[0]]; const z = Math.hypot(n[0], n[1]) || 1; n = [n[0] / z, n[1] / z]; if ((m[0] - C[0]) * n[0] + (m[1] - C[1]) * n[1] < 0) n = [-n[0], -n[1]]; s += txt(m[0] + n[0] * 17, m[1] + n[1] * 17 + 4, lab, `text-anchor="middle" font-style="italic" ${halo}`); }
      for (const n of Object.keys(P)) { if (d.hiddenPoints?.includes(n)) continue; const [x, y] = X(n), o = u(C, [x, y]), zero = Math.hypot(x - C[0], y - C[1]) < 4; s += `<circle cx="${f(x)}" cy="${f(y)}" r="2.8" fill="${INK}"/>` + txt(x + (zero ? 10 : o[0] * 17), y + (zero ? -9 : o[1] * 17) + 4, n, `text-anchor="middle" font-weight="700" ${halo}`); }
      return wrap(W, H, s);
    }
    case 'flow': {
      const ids = new Set(d.nodes.map(n => n.id)); for (const e of d.edges) if (!ids.has(e.from) || !ids.has(e.to)) throw new StudioError('diagram', `Schéma : la flèche ${e.from} → ${e.to} vise une étape absente.`);
      const depth = new Map(d.nodes.map(n => [n.id, 0])); const fwd: typeof d.edges = [];
      // Les retours en arrière sont dessinés sur le côté et n'influencent pas les niveaux.
      const order = new Map(d.nodes.map((n, i) => [n.id, i])); for (const e of d.edges) if (order.get(e.to)! > order.get(e.from)!) fwd.push(e);
      for (let i = 0; i < d.nodes.length; i++) for (const e of fwd) depth.set(e.to, Math.max(depth.get(e.to)!, depth.get(e.from)! + 1));
      const lines = (s: string) => { const o: string[] = []; let c = ''; for (const w of s.split(/\s+/)) { if ((c + ' ' + w).trim().length > 22 && c) { o.push(c); c = w; } else c = (c + ' ' + w).trim(); } if (c) o.push(c); return o; };
      const rows: string[][] = []; d.nodes.forEach(n => (rows[depth.get(n.id)!] ??= []).push(n.id)); const bw = 178, gx = 34, gy = 52;
      const hOf = (id: string) => { const n = d.nodes.find(x => x.id === id)!; return Math.max(44, lines(n.label).length * 17 + 22) + (n.shape === 'diamond' ? 26 : 0); };
      const back = d.edges.filter(e => !fwd.includes(e)).length, W = Math.max(...rows.map(r => r.length)) * (bw + gx) - gx + 24 + (back ? 40 + back * 14 : 0), inner = W - (back ? 40 + back * 14 : 0); const pos = new Map<string, { x: number; y: number; h: number }>(); let y = 14, s = '';
      for (const r of rows) { const h = Math.max(...r.map(hOf)); r.forEach((id, i) => pos.set(id, { x: inner / 2 + (i - (r.length - 1) / 2) * (bw + gx), y: y + h / 2, h: hOf(id) })); y += h + gy; }
      const H = y - gy + 14; s += `<defs><marker id="dg-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L8 4L0 8Z" fill="${INK}"/></marker></defs>`; let side = 0;
      for (const e of d.edges) { const a = pos.get(e.from)!, b = pos.get(e.to)!; if (fwd.includes(e)) { const y1 = a.y + a.h / 2, y2 = b.y - b.h / 2, m = y2 - gy / 2; s += `<path d="M${f(a.x)} ${f(y1)}${a.x === b.x ? '' : `V${f(m)}H${f(b.x)}`}V${f(y2 - 1)}" fill="none" stroke="${INK}" stroke-width="1.5" marker-end="url(#dg-arrow)"/>` + (e.label ? txt((a.x + b.x) / 2 + (a.x === b.x ? 8 : 0), a.x === b.x ? (y1 + y2) / 2 + 4 : m - 6, e.label, `${a.x === b.x ? '' : 'text-anchor="middle"'} font-size="12" ${halo}`) : ''); } else { const x = inner + 14 + side++ * 14; s += `<path d="M${f(a.x + bw / 2)} ${f(a.y)}H${f(x)}V${f(b.y)}H${f(b.x + bw / 2 + 2)}" fill="none" stroke="${INK}" stroke-width="1.5" stroke-dasharray="5 4" marker-end="url(#dg-arrow)"/>` + (e.label ? txt(x - 6, (a.y + b.y) / 2, e.label, `text-anchor="end" font-size="12" ${halo}`) : ''); } }
      for (const n of d.nodes) { const p = pos.get(n.id)!, l = lines(n.label), x = p.x - bw / 2, yy = p.y - p.h / 2; s += n.shape === 'diamond' ? `<path d="M${f(p.x)} ${f(yy)}L${f(p.x + bw / 2)} ${f(p.y)}L${f(p.x)} ${f(yy + p.h)}L${f(x)} ${f(p.y)}Z" fill="#fff" stroke="${accent}" stroke-width="1.8"/>` : `<rect x="${f(x)}" y="${f(yy)}" width="${bw}" height="${f(p.h)}" rx="${n.shape === 'round' ? f(p.h / 2) : 7}" fill="${accent}" fill-opacity=".09" stroke="${accent}" stroke-width="1.6"/>`; l.forEach((q, i) => { s += txt(p.x, p.y + (i - (l.length - 1) / 2) * 17 + 4.5, q, 'text-anchor="middle" font-weight="600"'); }); }
      return wrap(W, H, s);
    }
    default: throw new StudioError('diagram', `Type de diagramme inconnu : ${(d as any).type}`);
  }
}

/** Largeur en % de la page, limitée pour qu'une figure haute ne dépasse pas une demi-page. */
export const figureWidth = (d: { width: number; height: number }, asked?: number) =>
  Math.min(100, Math.max(15, asked ?? Math.min(100, (d.width / 640) * 100)), (105 / 174) * 100 * (d.width / d.height));
