/** Ajout d'une API : une seule case. Le service est reconnu d'après la clé, sans l'envoyer nulle part. */
import { ArrowRight, Check, KeyRound, ScanSearch } from 'lucide-react';
import { useState } from 'react';
import { cleanKey, detectKey, SERVICES } from '../shared/services';
import { call } from './bridge';
import { attempt, get, saveSettings, set, toast, useApp } from './store';
import { Button, Field } from './ui';

export function AddKey({ onDone, onClose, welcome }: { onDone?: (name: string) => void; onClose?: () => void; welcome?: boolean }) {
  const encryption = useApp(s => s.encryption), [key, setK] = useState(''), [name, setN] = useState(''), [pick, setP] = useState(''), [url, setU] = useState(''), [kind, setKind] = useState<'openai' | 'anthropic'>('openai'), [model, setM] = useState(''), [other, setO] = useState(false), [busy, setB] = useState<'' | 'test' | 'add'>(''), [msg, setMsg] = useState<{ ok: boolean; t: string; h?: string; url?: string } | null>(null);
  const k = cleanKey(key), d = detectKey(k), found = other ? undefined : d.service, custom = pick === 'autre', svc = found ?? SERVICES.find(s => s.id === pick), choose = !d.foreign && !found && (k.length > 5 || other), ready = !d.foreign && (custom ? !!url.trim() : !!k && !!svc);
  const reset = () => setMsg(null), input = () => ({ key, name: name.trim() || undefined, ...(custom ? { baseUrl: url, kind, model: model.trim() || undefined } : { service: svc?.id }) });
  const run = async (what: 'test' | 'add') => {
    setB(what); reset();
    try {
      if (what === 'test') { const r = await call('provider.probe', input()); setMsg({ ok: true, t: `Connexion réussie avec ${r.name}${r.count ? ` : ${r.count} modèle${r.count > 1 ? 's' : ''} disponible${r.count > 1 ? 's' : ''}` : ''}.`, h: r.note }); return; }
      const r = await call('provider.addKey', input()), cur = get().settings.model; set({ providers: r.providers });
      const using = !r.providers.some(p => p.id === cur.providerId && p.hasKey); if (using) await saveSettings({ model: { providerId: r.id, model: r.model } });
      toast(`${r.name} est ajouté, ${r.count} modèle${r.count > 1 ? 's' : ''}.`, 'ok', using || cur.providerId === r.id ? undefined : 'Choisissez l’un de ses modèles dans la barre du haut.'); setK(''); setN(''); setP(''); setU(''); setO(false); onDone?.(r.name);
    } catch (e: any) { setMsg({ ok: false, t: e.message, h: e.hint, url: e.url }); } finally { setB(''); }
  };
  return <form className="addkey" onSubmit={e => { e.preventDefault(); if (ready && !busy) void run('add'); }}>
    <label className="keybox"><KeyRound size={18} /><input type="password" autoFocus={!welcome} autoComplete="off" spellCheck={false} value={key} onChange={e => { setK(e.target.value); setO(false); setP(''); reset(); }} placeholder="Collez votre clé API" aria-label="Clé API" />{found && <em key={found.id}><Check size={14} />{found.name}</em>}</label>
    {d.foreign && <p className="msg bad" role="alert">Ceci est un jeton {d.foreign}, pas une clé d’IA.{['GitHub', 'Supabase'].includes(d.foreign) && ' Ajoutez-le dans Réglages › Connecteurs.'}</p>}
    {choose && <div className="which"><p><ScanSearch size={16} /><span><b>De quel service vient cette clé ?</b> Sa forme ne permet pas de le savoir avec certitude. Elle n’a été envoyée nulle part.</span></p><div className="opts" role="group" aria-label="Service">{SERVICES.map(s => <button key={s.id} type="button" aria-pressed={pick === s.id} onClick={() => { setP(s.id); reset(); }}>{s.name}</button>)}<button type="button" aria-pressed={custom} onClick={() => { setP('autre'); reset(); }}>Autre adresse</button></div></div>}
    {choose && custom && <><Field label="Adresse de l’API" hint="Exemple : https://api.exemple.com/v1. Un serveur sur cet ordinateur (http://localhost) est accepté, même sans clé."><input value={url} onChange={e => { setU(e.target.value); reset(); }} /></Field><div className="cols"><Field label="Format"><select value={kind} onChange={e => setKind(e.target.value as any)}><option value="openai">Compatible OpenAI</option><option value="anthropic">Compatible Anthropic</option></select></Field><Field label="Modèle (facultatif)" hint="Utile si le service ne donne pas sa liste."><input value={model} onChange={e => setM(e.target.value)} /></Field></div></>}
    {!welcome && (ready || !!name) && <Field label="Nom (facultatif)"><input value={name} onChange={e => setN(e.target.value)} placeholder={custom ? 'Choisi d’après l’adresse' : svc?.name} /></Field>}
    {!encryption && <p className="msg bad">Le chiffrement de Windows est indisponible : aucune clé ne sera enregistrée.</p>}
    {msg && <p className={`msg ${msg.ok ? 'good' : 'bad'}`} role="status">{msg.ok && <Check size={14} />}{msg.t} {msg.h}{msg.url && <> <button type="button" className="link" onClick={() => void attempt(() => call('preview.external', msg.url!))}>Ouvrir la page</button></>}</p>}
    <div className="row"><Button busy={busy === 'test'} disabled={!ready || !!busy} onClick={() => void run('test')}>Tester</Button><Button type="submit" kind="main" busy={busy === 'add'} disabled={!ready || !!busy}>Ajouter{welcome && <ArrowRight size={15} />}</Button>{onClose && <Button kind="ghost" onClick={onClose}>Annuler</Button>}{!choose && !d.foreign && <button type="button" className="link quiet" onClick={() => { setO(true); setP(k ? '' : 'autre'); reset(); }}>{found ? 'Ce n’est pas ce service' : 'Utiliser une adresse personnelle'}</button>}</div>
  </form>;
}
