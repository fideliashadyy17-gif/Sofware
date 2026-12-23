/** Faux serveur d'IA compatible OpenAI et Anthropic, pour les essais uniquement. */
import http from 'node:http';
export type Turn = { text?: string; tools?: { name: string; args: any }[]; status?: number; body?: any; headers?: Record<string, string>; cut?: boolean; hang?: boolean; rawArgs?: string };
export type Brain = (req: { messages: any[]; tools: string[]; system: string; body: any; n: number; headers: http.IncomingHttpHeaders }) => Turn;
export async function mockLlm(brain: Brain, port = 0) {
  let n = 0; const seen: any[] = [], errors: Error[] = [];
  const srv = http.createServer(async (q, r) => {
    let b = ''; for await (const c of q) b += c; const J = (c: number, x: any, h = {}) => { r.writeHead(c, { 'content-type': 'application/json', ...h }); r.end(JSON.stringify(x)); };
    const key = String(q.headers.authorization ?? q.headers['x-api-key'] ?? '').replace('Bearer ', '');
    if (/mauvaise-cle/.test(key)) return J(401, { error: { code: 'invalid_or_inactive_api_key', message: `invalid key ${key}`, type: 'invalid_request_error' } });
    if (q.url!.includes('/models')) return J(200, { data: [{ id: 'arena-auto' }, { id: 'modele-a', name: 'Modèle A', pricing: { prompt: '0.000001', completion: '0.000002' }, context_length: 200000 }, { id: 'modele-b', pricing: { prompt: '0', completion: '0' } }] });
    if (q.url!.endsWith('/key')) return J(200, { data: { limit_remaining: 4.2 } });
    if (q.url!.endsWith('/audio/transcriptions')) { seen.push({ audio: b.length, lang: /name="language"\s+(\w+)/.exec(b)?.[1] }); return /mode-texte/.test(b) ? J(404, { error: { message: 'unknown model' } }) : J(200, { text: 'Prépare un examen de mathématiques sur les fonctions.' }); }
    const body = JSON.parse(b || '{}'), an = q.url!.endsWith('/messages'); seen.push(body);
    let t: Turn; try { t = brain({ messages: body.messages, tools: (body.tools ?? []).map((x: any) => x.function?.name ?? x.name), system: an ? body.system?.[0]?.text ?? '' : body.messages[0].content, body, n: n++, headers: q.headers }); } catch (e: any) { errors.push(e); return J(400, { error: { message: e.message } }); }
    if (t.status) return J(t.status, t.body ?? { error: { message: 'erreur' } }, t.headers); if (t.hang) return;
    r.writeHead(200, { 'content-type': 'text/event-stream' }); const S = (x: any, e?: string) => r.write(`${e ? `event: ${e}\n` : ''}data: ${JSON.stringify(x)}\n\n`);
    const words = (t.text ?? '').match(/[\s\S]{1,14}/g) ?? [];
    if (an) {
      S({ type: 'message_start', message: { usage: { input_tokens: 100 } } }); let i = 0; if (words.length) { S({ type: 'content_block_start', index: 0, content_block: { type: 'text' } }); for (const w of words) S({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: w } }); i = 1; }
      for (const x of t.tools ?? []) { S({ type: 'content_block_start', index: i, content_block: { type: 'tool_use', id: `tu_${n}_${i}`, name: x.name } }); for (const p of JSON.stringify(x.args).match(/[\s\S]{1,40}/g)!) S({ type: 'content_block_delta', index: i, delta: { type: 'input_json_delta', partial_json: p } }); i++; }
      S({ type: 'message_delta', delta: { stop_reason: t.tools ? 'tool_use' : 'end_turn' }, usage: { output_tokens: 20 } }); S({ type: 'message_stop' }); return r.end();
    }
    for (const w of words) { S({ choices: [{ delta: { content: w } }] }); await new Promise(z => setTimeout(z, 4)); }
    if (t.cut) return r.destroy();
    (t.tools ?? []).forEach((x, i) => { const a = t.rawArgs ?? JSON.stringify(x.args); S({ choices: [{ delta: { tool_calls: [{ index: i, id: `c_${n}_${i}`, type: 'function', function: { name: x.name, arguments: '' } }] } }] }); for (const p of a.match(/[\s\S]{1,60}/g) ?? []) S({ choices: [{ delta: { tool_calls: [{ index: i, function: { arguments: p } }] } }] }); });
    S({ choices: [{ delta: {}, finish_reason: t.rawArgs ? 'length' : t.tools ? 'tool_calls' : 'stop' }] }); S({ choices: [], usage: { prompt_tokens: 1000, completion_tokens: 50 } }); r.write('data: [DONE]\n\n'); r.end();
  });
  await new Promise<void>(z => srv.listen(port, '127.0.0.1', z)); const url = `http://127.0.0.1:${(srv.address() as any).port}/v1`;
  return { url, seen, errors, close: () => { srv.closeAllConnections(); srv.close(); }, count: () => n };
}
export const lastText = (ms: any[]): string => { const c = ms.at(-1)?.content; return typeof c === 'string' ? c : (c ?? []).map((x: any) => x.text ?? x.content ?? '').join('\n'); };
