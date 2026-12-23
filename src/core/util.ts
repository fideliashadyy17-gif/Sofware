import { randomBytes, createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { PublicError } from '../shared/types';

export const uid = (p = '') => p + randomBytes(8).toString('hex');
export const sha = (b: Buffer | string) => createHash('sha256').update(b).digest('hex');
export const isWin = process.platform === 'win32';

export class StudioError extends Error {
  constructor(public code: string, message: string, public hint?: string, public extra: { retryable?: boolean; retryAfter?: number; url?: string; status?: number } = {}) { super(message); }
  toPublic(): PublicError { return { code: this.code, message: this.message, hint: this.hint, url: this.extra.url }; }
}
export const toPublic = (e: unknown): PublicError =>
  e instanceof StudioError ? e.toPublic() : { code: 'internal', message: e instanceof Error ? e.message : String(e) };

/** Écriture atomique : le fichier précédent n'est jamais laissé à moitié écrit. */
export async function writeAtomic(file: string, data: string | Buffer) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${randomBytes(4).toString('hex')}.tmp`;
  await fs.writeFile(tmp, data);
  for (let i = 0; ; i++) {
    try { await fs.rename(tmp, file); return; }
    catch (e: any) {
      // Sous Windows, un antivirus ou l'indexation peut verrouiller brièvement la cible.
      if (i >= 6 || !['EPERM', 'EACCES', 'EBUSY'].includes(e.code)) { await fs.rm(tmp, { force: true }); throw e; }
      await new Promise(r => setTimeout(r, 30 * 2 ** i));
    }
  }
}

export async function readJson<T>(file: string): Promise<T | undefined> {
  try { return JSON.parse(await fs.readFile(file, 'utf8')); }
  catch (e: any) { if (e.code === 'ENOENT') return undefined; throw e; }
}

export const clip = (s: string, max: number) =>
  s.length <= max ? s : `${s.slice(0, Math.floor(max * 0.6))}\n\n… [${s.length - max} caractères masqués] …\n\n${s.slice(-Math.floor(max * 0.4))}`;

export const sleep = (ms: number, signal?: AbortSignal) => new Promise<void>((res, rej) => {
  if (signal?.aborted) return rej(new StudioError('aborted', 'Arrêté.'));
  const t = setTimeout(() => { signal?.removeEventListener('abort', on); res(); }, ms);
  const on = () => { clearTimeout(t); rej(new StudioError('aborted', 'Arrêté.')); };
  signal?.addEventListener('abort', on, { once: true });
});

/** Vrai si `child` est `parent` ou se trouve dedans. */
export function inside(parent: string, child: string) {
  const r = path.relative(parent, child);
  return r === '' || (!r.startsWith('..' + path.sep) && r !== '..' && !path.isAbsolute(r));
}

/** Résout les liens symboliques, même si la fin du chemin n'existe pas encore. */
export async function realish(p: string): Promise<string> {
  let cur = path.resolve(p); const tail: string[] = [];
  for (;;) {
    try { return path.join(await fs.realpath(cur), ...tail); }
    catch (e: any) {
      if (e.code !== 'ENOENT' && e.code !== 'ENOTDIR') throw e;
      const up = path.dirname(cur); if (up === cur) return path.resolve(p);
      tail.unshift(path.basename(cur)); cur = up;
    }
  }
}

export const IGNORED = new Set(['node_modules', '.git', 'dist', 'build', 'out', '.next', '.nuxt', '.svelte-kit', '.venv', 'venv', '__pycache__', '.cache', 'coverage', '.turbo', 'target', '.vercel']);
export const looksBinary = (b: Buffer) => b.subarray(0, 8000).includes(0);
