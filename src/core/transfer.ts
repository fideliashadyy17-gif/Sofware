/** Transfert des clés de l'ordinateur vers le téléphone : un paquet chiffré, montré en QR, lisible quelques minutes avec un code affiché séparément. Aucun serveur. */
import { createCipheriv, createDecipheriv, randomBytes, randomInt, scrypt } from 'node:crypto';
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import type { ModelRef } from '../shared/types';
import { StudioError } from './util';

export interface Parcel {
  services: { id: string; name: string; kind: 'openai' | 'anthropic'; baseUrl: string; service?: string; builtin?: boolean; key: string; model?: string }[];
  tokens: { id: 'github' | 'vercel' | 'supabase'; token: string; account?: string }[];
  model: ModelRef;
}
export const LIFE = 5 * 60_000;
const TAG = 'AMKDD1', SIZE = 320, ABC = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
/** Lent exprès : essayer tous les codes d'un QR photographié n'est pas réaliste. */
const derive = (code: string, salt: Buffer) => new Promise<Buffer>((r, j) => scrypt(code, salt, 32, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, (e, k) => (e ? j(e) : r(k))));
const clean = (c: string) => c.toUpperCase().replace(/[^A-Z0-9]/g, '');

export async function seal(x: Parcel, now = Date.now()) {
  const code = Array.from({ length: 8 }, () => ABC[randomInt(ABC.length)]).join(''), id = randomBytes(3).toString('hex'), salt = randomBytes(16), iv = randomBytes(12), until = now + LIFE;
  const c = createCipheriv('aes-256-gcm', await derive(code, salt), iv).setAAD(Buffer.from(TAG + id)), body = Buffer.concat([c.update(deflateRawSync(Buffer.from(JSON.stringify({ ...x, until })))), c.final()]);
  const all = Buffer.concat([salt, iv, c.getAuthTag(), body]).toString('base64url'), n = Math.ceil(all.length / SIZE);
  return { parts: Array.from({ length: n }, (_, i) => `${TAG}.${id}.${i + 1}.${n}.${all.slice(i * SIZE, (i + 1) * SIZE)}`), code: `${code.slice(0, 4)}-${code.slice(4)}`, until };
}
export async function unseal(parts: string[], code: string, now = Date.now()): Promise<Parcel> {
  const bad = () => new StudioError('transfer', 'Ce QR ne vient pas d’Agent MKDD, ou il est incomplet.', 'Affichez-en un nouveau depuis l’ordinateur.');
  const l = parts.map(p => p.split('.')); if (!l.length || l.some(p => p.length !== 5 || p[0] !== TAG || p[1] !== l[0][1] || p[3] !== l[0][3])) throw bad();
  const by = new Map(l.map(p => [Number(p[2]), p[4]])), n = Number(l[0][3]); let all = ''; for (let i = 1; i <= n; i++) { if (!by.has(i)) throw bad(); all += by.get(i); }
  const b = Buffer.from(all, 'base64url'); if (b.length < 45) throw bad(); let x: Parcel & { until: number };
  try { const d = createDecipheriv('aes-256-gcm', await derive(clean(code), b.subarray(0, 16)), b.subarray(16, 28)); d.setAAD(Buffer.from(TAG + l[0][1])); d.setAuthTag(b.subarray(28, 44)); x = JSON.parse(inflateRawSync(Buffer.concat([d.update(b.subarray(44)), d.final()])).toString('utf8')); }
  catch { throw new StudioError('transfer_code', 'Ce code n’est pas le bon.', 'Recopiez les 8 caractères affichés par l’ordinateur.'); }
  if (!(now <= x.until && x.until <= now + LIFE * 2)) throw new StudioError('transfer_old', 'Ce QR n’est plus valable.', 'Affichez-en un nouveau. Si cela recommence, vérifiez l’heure du téléphone.');
  return x;
}
