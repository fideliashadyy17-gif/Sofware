import { describe, expect, it } from 'vitest';
import { LIFE, seal, unseal } from '../src/core/transfer';

const parcel = { services: Array.from({ length: 5 }, (_, i) => ({ id: `s${i}`, name: `Service ${i}`, kind: 'openai' as const, baseUrl: `https://s${i}.example/v1`, key: `sk-secret-${i}-${'x7Qz'.repeat(20)}`, model: 'm' })), tokens: [{ id: 'github' as const, token: 'ghp_secretgithub', account: 'moi' }], model: { providerId: 's0', model: 'm' } };
const code = (p: Promise<unknown>) => p.then(() => 'accepté', (e: any) => e.code);

describe('Transfert des clés vers le téléphone', () => {
  it('arrive entier avec le bon code, même tapé en minuscules et dans le désordre des QR', async () => {
    const r = await seal(parcel); expect(r.code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    const x = await unseal([...r.parts].reverse(), r.code.toLowerCase().replace('-', ' ')); expect(x.services).toEqual(parcel.services); expect(x.tokens).toEqual(parcel.tokens);
  });
  it('ne montre ni clé ni code dans le QR', async () => {
    const r = await seal(parcel), all = r.parts.map(p => p.split('.')[4]).join(''), raw = Buffer.from(all, 'base64url').toString('latin1');
    for (const s of [...parcel.services.map(x => x.key), 'ghp_secretgithub', 'Service 1', r.code.replace('-', '')]) { expect(r.parts.join('')).not.toContain(s); expect(raw).not.toContain(s); }
    expect((await seal(parcel)).code).not.toBe(r.code);
  });
  it('refuse un mauvais code, un QR modifié, incomplet, étranger ou périmé', async () => {
    const t = Date.now(), r = await seal(parcel, t), alt = [...r.parts]; alt[0] = alt[0].slice(0, -1) + (alt[0].endsWith('A') ? 'B' : 'A');
    expect(await code(unseal(r.parts, 'AAAA-AAAA', t))).toBe('transfer_code'); expect(await code(unseal(alt, r.code, t))).toBe('transfer_code');
    expect(await code(unseal(r.parts.slice(1), r.code, t))).toBe('transfer'); expect(await code(unseal(['https://exemple.com'], r.code, t))).toBe('transfer');
    expect(await code(unseal(r.parts, r.code, t + LIFE - 1000))).toBe('accepté'); expect(await code(unseal(r.parts, r.code, t + LIFE + 1000))).toBe('transfer_old');
  });
});
