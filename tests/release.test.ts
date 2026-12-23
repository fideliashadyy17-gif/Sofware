import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';
// @ts-expect-error script sans types
import { bump, checkFiles, nextVersion } from '../scripts/release.mjs';
import { tmp } from './util';

test('numéro de version : toujours supérieur à la dernière publication', () => {
  expect(nextVersion('1.0.1', [])).toBe('1.0.1'); expect(nextVersion('1.0.1', ['v1.0.1'])).toBe('1.0.2'); expect(nextVersion('1.0.1', ['v1.0.9', 'v1.0.10', 'v1.0.2'])).toBe('1.0.11');
  expect(nextVersion('1.1.0', ['v1.0.10'])).toBe('1.1.0'); expect(nextVersion('1.1.0', ['v1.1.0'])).toBe('1.1.1'); expect(nextVersion('1.0.1', ['essai', 'v2.0.0'])).toBe('2.0.1'); expect(() => nextVersion('abc', [])).toThrow(/invalide/); expect(bump('1.9.9')).toBe('1.9.10');
});
test('publication refusée si un fichier manque ou ne correspond pas', async () => {
  const d = await tmp(), exe = 'Agent-Studio-Installation-1.0.1.exe'; expect(() => checkFiles(d, '1.0.1')).toThrow(/manquant/);
  await fs.writeFile(path.join(d, exe), 'bon'); await fs.writeFile(path.join(d, exe + '.blockmap'), 'x'); const sha = createHash('sha512').update('bon').digest('base64'); await fs.writeFile(path.join(d, 'latest.yml'), `version: 1.0.1\npath: ${exe}\nsha512: ${sha}\n`);
  expect(checkFiles(d, '1.0.1').files).toHaveLength(3); await fs.writeFile(path.join(d, exe), 'autre'); expect(() => checkFiles(d, '1.0.1')).toThrow(/ne correspond pas/);
});
