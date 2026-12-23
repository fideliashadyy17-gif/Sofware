import react from '@vitejs/plugin-react';
import path from 'node:path';
import { defineConfig } from 'vite';
const h = process.env.HARNESS === '1';
export default defineConfig({ root: path.join(import.meta.dirname, 'src/renderer'), base: './', plugins: [react()], define: { __HARNESS__: JSON.stringify(h) }, build: { outDir: path.join(import.meta.dirname, h ? 'out/harness/ui' : 'out/ui'), emptyOutDir: true, chunkSizeWarningLimit: 5000, assetsInlineLimit: 0, target: 'chrome140' }, logLevel: 'warn' });
