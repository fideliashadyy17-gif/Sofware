// Banc du téléphone : le vrai noyau Android dans Node 18 privé de données de langue, avec un faux Android (Chromium). NODE18=<chemin de node 18>.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
process.env.AWS_LAMBDA_JS_RUNTIME ??= 'nodejs22.x'; const chromium = (await import('@sparticuz/chromium')).default;
import puppeteer from 'puppeteer-core';
export const dir = mkdtempSync(path.join(os.tmpdir(), 'android-')), token = randomBytes(24).toString('hex'), key = randomBytes(32).toString('base64'), out = path.resolve('out/android');
export const mock = spawn(process.execPath, ['out/harness/mock.cjs'], { env: { ...process.env, PORT: '4711' }, stdio: 'ignore' });
const pre = path.join(dir, 'pauvre.cjs'); writeFileSync(pre, `delete globalThis.Intl;String.prototype.normalize=function(){return String(this)};const D=TextDecoder;globalThis.TextDecoder=class extends D{constructor(e,o){if(o&&o.fatal)throw new TypeError('ERR_NO_ICU');super(e,o)}};`);
export const b = await puppeteer.launch({ args: [...chromium.args.filter(a => a !== '--disable-web-security').map(a => (a.startsWith('--disable-features=') ? a + ',LocalNetworkAccessChecks' : a)), '--no-sandbox'], executablePath: await chromium.executablePath(), headless: 'shell' }),  seen = [];
const does = {
  async pdf({ html, out, js }) { const p = await b.newPage(); await p.setViewport({ width: 658, height: 1000 }); await p.emulateMediaType('print'); await p.setContent(readFileSync(html, 'utf8'), { waitUntil: 'load' }); const o = await p.evaluate(js); writeFileSync(out, await p.pdf({ preferCSSPageSize: true, printBackground: true })); await p.close(); return JSON.stringify(o); },
  async png({ svg, w, h }) { const p = await b.newPage(); await p.setViewport({ width: w, height: h }); await p.setContent(`<style>*{margin:0}</style>${svg}`); const x = await p.screenshot({ type: 'png' }); await p.close(); return Buffer.from(x).toString('base64'); },
  async inspect({ url, w, h, out }) { const p = await b.newPage(); await p.setViewport({ width: w, height: h }); await p.goto(url); writeFileSync(out, await p.screenshot({ type: 'jpeg' })); const r = { title: await p.title(), text: await p.evaluate(() => document.body.innerText), errors: [], overflowX: false }; await p.close(); return r; },
};
let ready; const up = new Promise(r => { ready = r; });
export const srv = net.createServer(s => { let t = ''; s.on('error', () => {}).setEncoding('utf8').on('data', async d => { t += d; for (let i; (i = t.indexOf('\n')) >= 0;) { const m = JSON.parse(t.slice(0, i)); t = t.slice(i + 1); if (m.token) { if (m.token !== token) return s.destroy(); s.write(JSON.stringify({ hello: { key, data: path.join(dir, 'donnees'), documents: path.join(dir, 'documents'), cache: path.join(dir, 'cache'), version: '1.0.0', whisper: [] } }) + '\n'); ready(m.port); } else { seen.push(m.m); let v = null, e; try { v = (await does[m.m]?.(m.a)) ?? null; } catch (x) { e = x.message; } s.write(JSON.stringify({ id: m.id, v, e }) + '\n'); } } }); }).listen(0, '127.0.0.1');
await new Promise(r => srv.once('listening', r)); mkdirSync(path.join(dir, 'cache'));
export const p = spawn(process.env.NODE18, ['--require', pre, path.join(out, 'noyau/main.cjs'), String(srv.address().port), token], { stdio: ['ignore', 'pipe', 'inherit'], env: { PATH: process.env.PATH, HOME: dir, TMPDIR: path.join(dir, 'cache') } }); p.on('exit', c => { if (c) { console.log('✗ ÉCHEC : le noyau s’est arrêté'); mock.kill(); process.exit(1); } }); export let log = ''; p.stdout.on('data', d => { log += d; });
export const port = await up, raw = (body, origin = 'https://localhost') => fetch(`http://127.0.0.1:${port}/api`, { method: 'POST', headers: { origin }, body: JSON.stringify(body) }), call = async (name, ...args) => { const r = await (await raw({ t: token, name, args })).json(); if (r.e) throw Object.assign(new Error(r.e.message), r.e); return r.v; };

let bad = 0; export const check = (n, ok, d = '') => { console.log(`${ok ? '✓' : '✗ ÉCHEC'} ${n}${d ? ` (${d})` : ''}`); if (!ok) bad++; };
export const end = async () => { console.log('Services Android appelés :', [...new Set(seen)].join(', ')); p.kill(); mock.kill(); srv.close(); await b.close(); process.exit(bad ? 1 : 0); };
