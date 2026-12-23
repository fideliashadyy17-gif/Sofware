import { spawn, type ChildProcess } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { isWin, StudioError, uid } from './util';

const strip = (s: string) => s.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07]*(\x07|\x1b\\)/g, '');

export function killTree(p: ChildProcess) {
  if (!p.pid || p.exitCode !== null) return;
  if (isWin) spawn('taskkill', ['/pid', String(p.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }).on('error', () => p.kill());
  else try { process.kill(-p.pid, 'SIGKILL'); } catch { p.kill('SIGKILL'); }
}
/** cmd.exe en UTF-8 sous Windows ; sh ailleurs. */
export function launch(cmd: string, cwd: string): ChildProcess {
  const env = { ...process.env, FORCE_COLOR: '0', NO_COLOR: '1', PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1', BROWSER: 'none' };
  delete (env as any).ELECTRON_RUN_AS_NODE; delete (env as any).NODE_OPTIONS;
  return isWin
    // cmd.exe ne relit la page de code qu'au démarrage : la commande passe donc par un second cmd, sans être réinterprétée par le premier.
    ? spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/v:on', '/s', '/c', '"chcp 65001>nul & cmd.exe /d /v:off /s /c "!AGENT_CMD!""'], { cwd, env: { ...env, AGENT_CMD: cmd }, windowsHide: true, windowsVerbatimArguments: true, stdio: ['ignore', 'pipe', 'pipe'] })
    : spawn('/bin/sh', ['-c', cmd], { cwd, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
}

export function run(cmd: string, cwd: string, timeoutMs: number, signal: AbortSignal, onData?: (s: string) => void): Promise<{ code: number | null; output: string; timedOut: boolean }> {
  return new Promise((res, rej) => {
    if (signal.aborted) return rej(new StudioError('aborted', 'Arrêté.'));
    const p = launch(cmd, cwd); let out = '', timedOut = false, done = false;
    p.stdout!.setEncoding('utf8'); p.stderr!.setEncoding('utf8');
    const add = (b: string) => { const s = strip(b); if (out.length < 400_000) out += s; onData?.(s); };
    p.stdout!.on('data', add); p.stderr!.on('data', add);
    const t = setTimeout(() => { timedOut = true; killTree(p); }, timeoutMs);
    const stop = () => killTree(p); signal.addEventListener('abort', stop, { once: true });
    const end = (fn: () => void) => { if (done) return; done = true; clearTimeout(t); signal.removeEventListener('abort', stop); fn(); };
    p.on('error', e => end(() => rej(new StudioError('command', `Commande impossible à lancer : ${e.message}`))));
    const finish = (code: number | null) => end(() => (signal.aborted ? rej(new StudioError('aborted', 'Arrêté.')) : res({ code, output: out, timedOut })));
    p.on('close', finish);
    // Un enfant détaché peut garder la sortie ouverte : on n'attend pas indéfiniment.
    p.on('exit', code => setTimeout(() => finish(code), 1500));
  });
}

export interface Proc { id: string; projectId: string; sessionId: string; command: string; child: ChildProcess; log: string; url?: string; running: boolean }

/** Serveurs de développement et autres commandes longues. */
export class Processes {
  list = new Map<string, Proc>();
  constructor(private emit: (e: 'proc' | 'procData', d: any) => void) {}
  view = (p: Proc) => ({ id: p.id, projectId: p.projectId, command: p.command, running: p.running, url: p.url });
  async start(cmd: string, cwd: string, projectId: string, sessionId: string, waitMs: number, signal: AbortSignal) {
    const child = launch(cmd, cwd), p: Proc = { id: uid('p'), projectId, sessionId, command: cmd, child, log: '', running: true };
    this.list.set(p.id, p); this.emit('proc', this.view(p));
    child.stdout!.setEncoding('utf8'); child.stderr!.setEncoding('utf8');
    const add = (b: string) => {
      const s = strip(b); p.log = (p.log + s).slice(-60_000); this.emit('procData', { id: p.id, data: s });
      const u = !p.url && p.log.match(/https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\]):\d+[^\s"'<>)]*/);
      if (u) { p.url = u[0].replace(/0\.0\.0\.0|\[::1?\]/, 'localhost'); this.emit('proc', this.view(p)); }
    };
    child.stdout!.on('data', add); child.stderr!.on('data', add);
    const end = () => { if (p.running) { p.running = false; this.emit('proc', this.view(p)); } };
    child.on('exit', end); child.on('error', e => { p.log += e.message; end(); });
    const until = Date.now() + waitMs;
    while (p.running && !p.url && Date.now() < until && !signal.aborted) await new Promise(r => setTimeout(r, 150));
    if (signal.aborted) this.stop(p.id);
    return p;
  }
  stop(id: string) { const p = this.list.get(id); if (p?.running) killTree(p.child); return !!p; }
  stopSession(sessionId: string) { for (const p of this.list.values()) if (p.sessionId === sessionId) this.stop(p.id); }
  stopAll() { for (const p of this.list.values()) this.stop(p.id); }
}

/** Terminal interactif de l'utilisateur (ConPTY sous Windows). */
export class Terminals {
  private terms = new Map<string, any>();
  constructor(private emit: (e: 'term' | 'termExit', d: any) => void) {}
  open(cwd: string, cols: number, rows: number) {
    const pty = createRequire(path.join(__dirname, 'x.js'))('@lydell/node-pty');
    const id = uid('t'), env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; delete env.NODE_OPTIONS;
    const t = pty.spawn(isWin ? 'powershell.exe' : process.env.SHELL || '/bin/bash', isWin ? ['-NoLogo'] : [], { name: 'xterm-256color', cols, rows, cwd, env });
    this.terms.set(id, t);
    t.onData((data: string) => this.emit('term', { id, data }));
    t.onExit(() => { this.terms.delete(id); this.emit('termExit', { id }); });
    return id;
  }
  write(id: string, d: string) { this.terms.get(id)?.write(d); }
  resize(id: string, c: number, r: number) { try { this.terms.get(id)?.resize(Math.max(2, c), Math.max(1, r)); } catch { /* terminal déjà fermé */ } }
  close(id: string) { try { this.terms.get(id)?.kill(); } catch { /* déjà fermé */ } this.terms.delete(id); }
  closeAll() { for (const id of [...this.terms.keys()]) this.close(id); }
}
