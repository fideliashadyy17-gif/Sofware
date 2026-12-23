import type { Host } from '../host';
import { StudioError } from '../util';
import { api } from './http';

export class Supabase {
  constructor(private host: Host, private token: () => string, private base = 'https://api.supabase.com', private projectUrl = (ref: string) => `https://${ref}.supabase.co`) {}
  private call = (p: string, o: any = {}) => api(this.host, 'Supabase', this.base + p, this.token(), o);
  private ref = (r: string) => { if (!/^[a-z0-9]{8,40}$/.test(r)) throw new StudioError('supabase', 'Référence de projet Supabase invalide.'); return r; };
  me = async () => { const o = (await this.call('/v1/organizations')) as any[]; return o[0]?.name ?? 'Supabase'; };
  projects = async () => ((await this.call('/v1/projects')) as any[]).map(p => ({ ref: p.id ?? p.ref, name: p.name, region: p.region, status: p.status }));
  /** `readOnly` est appliqué par Supabase lui-même : la requête s'exécute avec un rôle en lecture seule. */
  sql = (ref: string, query: string, readOnly: boolean) => this.call(`/v1/projects/${this.ref(ref)}/database/query`, { method: 'POST', body: { query, read_only: readOnly } });
  tables = (ref: string) => this.sql(ref, `select t.table_schema, t.table_name, json_agg(json_build_object('column', c.column_name, 'type', c.data_type) order by c.ordinal_position) as columns from information_schema.tables t join information_schema.columns c using (table_schema, table_name) where t.table_schema not in ('pg_catalog','information_schema','auth','storage','realtime','vault','extensions','graphql','graphql_public','supabase_migrations','pgbouncer') group by 1,2 order by 1,2 limit 200`, true);
  users = (ref: string) => this.sql(ref, 'select id, email, phone, created_at, last_sign_in_at, email_confirmed_at from auth.users order by created_at desc limit 100', true);
  auth = async (ref: string) => { const c = await this.call(`/v1/projects/${this.ref(ref)}/config/auth`); return Object.fromEntries(Object.entries(c).filter(([k]) => /^(site_url|disable_signup|external_\w+_enabled|mailer_autoconfirm|sms_autoconfirm|jwt_exp|uri_allow_list|password_min_length)$/.test(k))); };
  setAuth = (ref: string, patch: any) => this.call(`/v1/projects/${this.ref(ref)}/config/auth`, { method: 'PATCH', body: patch });
  private keys = async (ref: string) => (await this.call(`/v1/projects/${this.ref(ref)}/api-keys?reveal=true`)) as any[];
  /** Clé publique, destinée au navigateur. La clé de service n'est jamais transmise au modèle. */
  async client(ref: string) { const k = await this.keys(ref), p = k.find(x => x.type === 'publishable') ?? k.find(x => x.name === 'anon'); if (!p) throw new StudioError('supabase', 'Aucune clé publique sur ce projet.'); return { url: this.projectUrl(ref), publicKey: p.api_key as string }; }
  async createUser(ref: string, email: string, password: string) {
    const k = await this.keys(ref), s = k.find(x => x.name === 'service_role') ?? k.find(x => x.type === 'secret'); if (!s?.api_key) throw new StudioError('supabase', 'Clé de service indisponible.');
    const u = await api(this.host, 'Supabase', `${this.projectUrl(ref)}/auth/v1/admin/users`, s.api_key, { method: 'POST', headers: { apikey: s.api_key }, body: { email, password, email_confirm: true } }); return { id: u.id, email: u.email };
  }
}
