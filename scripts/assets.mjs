// Rassemble polices et styles KaTeX en base64 : les documents sont autonomes, même hors ligne.
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
const req = createRequire(import.meta.url), root = path.resolve(import.meta.dirname, '..');
const b64 = f => readFileSync(f).toString('base64');
const kdir = path.join(root, 'node_modules/katex/dist');
const katex = readFileSync(path.join(kdir, 'katex.min.css'), 'utf8').replace(/src:url\((fonts\/[^)]+\.woff2)\)[^;}]*/g, (_, f) => `src:url(data:font/woff2;base64,${b64(path.join(kdir, f))}) format("woff2")`);
const face = (fam, pkg, file, style = 'normal') => ['latin-ext', 'latin'].map(sub => `@font-face{font-family:"${fam}";font-style:${style};font-weight:200 900;src:url(data:font/woff2;base64,${b64(path.join(root, 'node_modules/@fontsource-variable', pkg, 'files', file.replace('*', sub)))}) format("woff2");unicode-range:${sub === 'latin' ? 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215' : 'U+0100-0130,U+0132-0151,U+0154-02BA,U+1E00-1E9F,U+1EF2-1EFF,U+20A0-20AB,U+20AD-20C0'}}`).join('');
const fonts = face('Bricolage', 'bricolage-grotesque', 'bricolage-grotesque-*-wght-normal.woff2') + face('Hanken', 'hanken-grotesk', 'hanken-grotesk-*-wght-normal.woff2')
  + face('SourceSerif', 'source-serif-4', 'source-serif-4-*-wght-normal.woff2') + face('SourceSerif', 'source-serif-4', 'source-serif-4-*-wght-italic.woff2', 'italic');
writeFileSync(path.join(root, 'src/core/docs/assets.generated.ts'), `// Généré par scripts/assets.mjs\nexport const KATEX_CSS=${JSON.stringify(katex)};\nexport const FONT_CSS=${JSON.stringify(fonts)};\n`);
void req;
