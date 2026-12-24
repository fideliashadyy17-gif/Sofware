// Un transfert comme l'ordinateur le prépare, avec une fausse clé, dessiné en images de QR.
import { build } from 'esbuild';
import qrcode from 'qrcode-generator';
export async function made() {
  await build({ entryPoints: ['src/core/transfer.ts'], bundle: true, platform: 'node', format: 'esm', outfile: 'out/harness/transfer.mjs', logLevel: 'error' }); const { seal } = await import('../out/harness/transfer.mjs');
  const r = await seal({ services: [1, 2, 3, 4].map(n => ({ id: `x${n}`, name: n === 1 ? 'Transféré' : `Service ${n}`, kind: 'openai', baseUrl: `https://exemple${n}.invalid/v1`, key: `sk-faux-${Array.from({ length: 80 }, () => Math.random().toString(36)[2] ?? 'a').join('')}`, model: 'modele' })), tokens: [], model: { providerId: 'x1', model: 'modele' } });
  return { ...r, png: r.parts.map(t => { const q = qrcode(0, 'M'); q.addData(t, 'Byte'); q.make(); return q.createDataURL(6, 24); }) };
}
