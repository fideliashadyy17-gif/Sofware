import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Decision, PermissionRequest } from '../src/shared/types';
import { createApi, Studio } from '../src/core/studio';
import { chromiumHost } from '../src/harness/chromium';
import { mockLlm, type Brain } from '../src/harness/mock-llm';
export const tmp = async () => fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'as-')));
export async function lab(brain: Brain, decide: (p: PermissionRequest) => Decision = () => 'once', settings: any = {}) {
  const dir = await tmp(), docs = await tmp(), llm = await mockLlm(brain), host = chromiumHost(docs), s = new Studio(host, dir); await s.init(); const api = createApi(s);
  const asked: PermissionRequest[] = [], events: [string, any][] = [];
  s.onAny((k, d) => { events.push([k, d]); if (k === 'permission') { asked.push(d); setTimeout(() => api['permission.answer'](d.id, decide(d)), 1); } if (k === 'question') setTimeout(() => api['question.answer'](d.id, d.options[0] ?? 'oui'), 1); });
  // On garde l'identifiant « arena », mais l'adresse pointe sur le faux serveur.
  s.store.config.providers[0].baseUrl = llm.url; await api['provider.connect']('arena', 'sk-secret-tres-long-123456', 'modele-a');
  await api['settings.set']({ model: { providerId: 'arena', model: 'modele-a' }, team: false, ...settings });
  const project = s.store.config.projects[0], root = await fs.realpath(project.path), sess = await api['session.create'](project.id);
  const go = async (text: string, att: any[] = [], o: any = {}) => { await s.agent.start(sess.id, text, att, o); return (await api['session.get'](sess.id)).items; };
  return { s, api, host, llm, dir, root, project, sid: sess.id, asked, events, go, close: async () => { await s.dispose(); llm.close(); if (llm.errors.length) throw llm.errors[0]; } };
}
