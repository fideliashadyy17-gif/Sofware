import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { getDefaultEnvironment, StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { McpServer, McpState } from '../../shared/types';
import type { Host } from '../host';
import type { ToolDef } from '../providers';
import { StudioError } from '../util';

export class Mcp {
  private live = new Map<string, { client: Client; server: McpServer; state: McpState; schema: Map<string, any> }>();
  private states = new Map<string, McpState>();
  constructor(private host: Host, private secret: (k: string) => string | undefined, private emit: (s: McpState) => void) {}
  private set(s: McpState) { this.states.set(s.id, s); this.emit(s); return s; }
  list = () => [...this.states.values()];
  async connect(s: McpServer): Promise<McpState> {
    await this.disconnect(s.id); this.set({ id: s.id, status: 'connecting', tools: [] });
    const client = new Client({ name: 'agent-studio', version: this.host.version });
    try {
      let t: any;
      if (this.host.phone && s.transport !== 'http') throw new Error('ce connecteur a besoin d’un ordinateur');
      if (s.transport === 'http') { const tok = this.secret(`mcp:${s.id}:token`), u = new URL(s.url ?? ''); if (u.protocol !== 'https:' && !['127.0.0.1', 'localhost'].includes(u.hostname)) throw new Error('l’adresse doit commencer par https://'); t = new StreamableHTTPClientTransport(u, { fetch: this.host.fetch as any, requestInit: tok ? { headers: { authorization: `Bearer ${tok}` } } : undefined }); }
      else { if (!s.command) throw new Error('commande manquante'); t = new StdioClientTransport({ command: s.command, args: s.args ?? [], stderr: 'ignore', env: { ...getDefaultEnvironment(), ...Object.fromEntries((s.envKeys ?? []).map(k => [k, this.secret(`mcp:${s.id}:env:${k}`) ?? ''])) } }); }
      await client.connect(t, { timeout: 45_000 }); const { tools } = await client.listTools();
      const state: McpState = { id: s.id, status: 'on', tools: tools.map(x => ({ name: x.name, description: x.description, readOnly: x.annotations?.readOnlyHint === true, destructive: x.annotations?.destructiveHint })) };
      client.onclose = () => { if (this.live.get(s.id)?.client === client) { this.live.delete(s.id); this.set({ id: s.id, status: 'off', tools: [] }); } };
      this.live.set(s.id, { client, server: s, state, schema: new Map(tools.map(x => [x.name, x.inputSchema])) }); return this.set(state);
    } catch (e: any) { await client.close().catch(() => {}); return this.set({ id: s.id, status: 'error', error: /ENOENT/.test(String(e?.message)) ? `Programme introuvable : ${s.command}` : String(e?.message ?? e).slice(0, 300), tools: [] }); }
  }
  async disconnect(id: string) { const l = this.live.get(id); this.live.delete(id); if (l) await l.client.close().catch(() => {}); this.set({ id, status: 'off', tools: [] }); }
  async closeAll() { await Promise.all([...this.live.keys()].map(i => this.disconnect(i))); }
  private nm = (id: string, t: string) => `mcp_${id.slice(-4)}_${t}`.replace(/[^\w-]/g, '_').slice(0, 64);
  defs(): ToolDef[] { return [...this.live.values()].flatMap(l => l.state.tools.map(t => ({ name: this.nm(l.server.id, t.name), description: `[${l.server.name}] ${t.description ?? t.name}`.slice(0, 900), parameters: l.schema.get(t.name) ?? { type: 'object', properties: {} } }))); }
  find(name: string) { for (const l of this.live.values()) for (const t of l.state.tools) if (this.nm(l.server.id, t.name) === name) return { server: l.server, tool: t }; return undefined; }
  async call(id: string, tool: string, args: any, signal: AbortSignal): Promise<{ text: string; error: boolean; image?: { mime: string; data: string } }> {
    const l = this.live.get(id); if (!l) throw new StudioError('mcp', 'Ce connecteur n’est plus connecté.');
    const r: any = await l.client.callTool({ name: tool, arguments: args }, undefined, { signal, timeout: 120_000 }); const img = r.content?.find((c: any) => c.type === 'image');
    return { text: (r.content ?? []).map((c: any) => (c.type === 'text' ? c.text : c.type === 'image' ? '[image]' : JSON.stringify(c))).join('\n') || JSON.stringify(r.structuredContent ?? {}), error: !!r.isError, image: img && { mime: img.mimeType, data: img.data } };
  }
}
