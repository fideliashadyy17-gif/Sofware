import react from '@vitejs/plugin-react';
import path from 'node:path';
import { defineConfig } from 'vite';
const h = process.env.HARNESS === '1', a = process.env.PHONE_UI === '1';
// Sur Android, l'interface joint le noyau à l'adresse locale du téléphone.
const csp = { name: 'csp', transformIndexHtml: t => a ? t.replace("connect-src 'self'", "connect-src 'self' http://127.0.0.1:*").replace('initial-scale=1', 'initial-scale=1, viewport-fit=cover') : t };
// Les mêmes écrans, dits pour un téléphone : les mots sont changés pendant la fabrication, Windows n'est pas touché.
const mots = { name: 'mots', enforce: 'pre', async transform(c, id) { if (!a || !/src[\\/](renderer|shared)[\\/].*\.tsx?$/.test(id) || /shared[\\/]phone|renderer[\\/]transfer/.test(id)) return; const { forPhone } = await import('./src/shared/phone.ts'); return { code: forPhone(c), map: null }; } };
export default defineConfig({ root: path.join(import.meta.dirname, 'src/renderer'), base: './', plugins: [mots, react(), csp], define: { __HARNESS__: JSON.stringify(h), __PHONE__: JSON.stringify(a) }, build: { outDir: path.join(import.meta.dirname, h ? 'out/harness/ui' : a ? 'out/android/public' : 'out/ui'), emptyOutDir: true, chunkSizeWarningLimit: 5000, assetsInlineLimit: 0, target: a ? 'chrome116' : 'chrome140' }, logLevel: 'warn' });
