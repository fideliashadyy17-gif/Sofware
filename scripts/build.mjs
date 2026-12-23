// Construit l'interface (Vite) et le processus principal (esbuild). --harness : banc d'essai sans Electron.
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
const root = path.resolve(import.meta.dirname, '..'), h = process.argv.includes('--harness'); process.chdir(root);
if (h) process.env.HARNESS = '1';
execFileSync(process.execPath, ['scripts/assets.mjs'], { stdio: 'inherit' });
if (!h) rmSync('out/main', { recursive: true, force: true }); mkdirSync('out', { recursive: true });
await (await import('vite')).build({ configFile: 'vite.config.mjs' });
const common = { bundle: true, platform: 'node', target: 'node22', format: 'cjs', logLevel: 'warning', legalComments: 'none', define: { 'import.meta.url': '__url' }, banner: { js: "const __url=require('node:url').pathToFileURL(__filename).href;" }, external: ['electron', '@lydell/node-pty', '@napi-rs/canvas'] };
if (h) await build({ ...common, entryPoints: ['src/harness/main.ts'], outfile: 'out/harness/harness.cjs', external: [...common.external, '@sparticuz/chromium', 'puppeteer-core'] });
else {
  await build({ ...common, entryPoints: ['src/harness/mock-main.ts'], outfile: 'out/harness/mock.cjs' });
  await build({ ...common, minify: true, keepNames: true, entryPoints: ['src/main/main.ts'], outfile: 'out/main/main.cjs' });
  await build({ ...common, banner: {}, define: {}, entryPoints: ['src/main/preload.ts'], outfile: 'out/main/preload.cjs' });
}
