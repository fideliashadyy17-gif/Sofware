/** Clés de l'ordinateur vers le téléphone : un QR chiffré et temporaire d'un côté, la caméra de l'autre. Le QR et le code ne sont jamais à l'écran en même temps. */
import jsQR from 'jsqr';
import { Check, QrCode, RotateCcw } from 'lucide-react';
import qrcode from 'qrcode-generator';
import { useEffect, useMemo, useRef, useState } from 'react';
import { mediaError, mediaFail } from './audio';
import { call } from './bridge';
import { get, saveSettings, set, toast, useApp } from './store';
import { Button, Field, Modal, Toggle } from './ui';

const close = () => set({ transfer: false });
/** Dessin du QR, toujours noir sur blanc pour rester lisible avec un thème sombre. */
function Qr({ text }: { text: string }) {
  const q = useMemo(() => { const q = qrcode(0, 'M'); q.addData(text, 'Byte'); q.make(); const n = q.getModuleCount(); let d = ''; for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x + 4} ${y + 4}h1v1h-1z`; return { n: n + 8, d }; }, [text]);
  return <svg viewBox={`0 0 ${q.n} ${q.n}`} role="img" aria-label="QR code à scanner" shapeRendering="crispEdges"><rect width={q.n} height={q.n} fill="#fff" /><path d={q.d} fill="#000" /></svg>;
}
export function TransferDialog() {
  const connectors = useApp(s => s.connectors.some(c => c.connected)), [also, setAlso] = useState(false), [p, setP] = useState<Awaited<ReturnType<typeof make>> | null>(null), [err, setErr] = useState(''), [i, setI] = useState(0), [left, setLeft] = useState(0), [step, setStep] = useState<'qr' | 'code'>('qr'), make = (connectors: boolean) => call('transfer.make', { connectors });
  const fresh = async () => { setErr(''); setP(null); setStep('qr'); setI(0); try { const x = await make(also); setLeft(Math.round((x.until - Date.now()) / 1000)); setP(x); } catch (e: any) { setErr([e.message, e.hint].filter(Boolean).join(' ')); } };
  useEffect(() => { void fresh(); }, [also]);
  useEffect(() => { if (!p) return; const a = setInterval(() => setI(n => (n + 1) % p.parts.length), 650), b = setInterval(() => setLeft(Math.max(0, Math.round((p.until - Date.now()) / 1000))), 500); return () => { clearInterval(a); clearInterval(b); }; }, [p]);
  const over = !!p && left <= 0;
  return <Modal title="Transférer vers mon téléphone" onClose={close} footer={<><small>{p && !over && `Valable encore ${Math.floor(left / 60)} min ${String(left % 60).padStart(2, '0')} s`}</small><span className="sp" />{p && !over && (step === 'qr' ? <Button kind="main" onClick={() => setStep('code')}>Le téléphone l’a lu</Button> : <Button onClick={() => setStep('qr')}>Revoir le QR</Button>)}{over && <Button kind="main" onClick={() => void fresh()}><RotateCcw size={16} />Nouveau QR</Button>}</>}>
    <div className="qr">{err ? <p className="msg bad" role="alert">{err}</p> : !p ? <p className="sub"><i className="spin" /> Préparation</p> : over ? <p className="sub">Ce QR n’est plus valable.</p> : step === 'qr'
      ? <><ol><li>Sur le téléphone, ouvrez Agent MKDD.</li><li>Appuyez sur « Importer depuis mon ordinateur » et visez ce QR.</li></ol><Qr text={p.parts[i % p.parts.length]} />{p.parts.length > 1 && <small>Le QR change tout seul ({p.parts.length} parties) : gardez le téléphone en face.</small>}</>
      : <><p>Tapez ce code sur le téléphone :</p><output className="code">{p.code}</output></>}
      {p && <p className="sub">Contient : {p.names.join(', ')}. Tout est chiffré, rien ne passe par Internet.</p>}{connectors && <Toggle on={also} onChange={setAlso} label="Inclure aussi GitHub, Vercel et Supabase" />}</div></Modal>;
}

export function TakeKeys() {
  const video = useRef<HTMLVideoElement>(null), [seen, setSeen] = useState<Map<number, string>>(new Map()), [total, setTotal] = useState(0), [code, setCode] = useState(''), [busy, setB] = useState(false), [err, setErr] = useState(''), [n, again] = useState(0), full = total > 0 && seen.size === total;
  useEffect(() => {
    let on = true, s: MediaStream | undefined, t: ReturnType<typeof setTimeout> | undefined, id = ''; const parts = new Map<number, string>(), c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true })!; setSeen(new Map()); setTotal(0); setErr(''); setCode('');
    const look = () => {
      const v = video.current; if (!on || !v) return;
      if (v.videoWidth) { const k = Math.min(1, 720 / Math.min(v.videoWidth, v.videoHeight)); c.width = Math.round(v.videoWidth * k); c.height = Math.round(v.videoHeight * k); g.drawImage(v, 0, 0, c.width, c.height); const d = g.getImageData(0, 0, c.width, c.height), r = jsQR(d.data, d.width, d.height, { inversionAttempts: 'dontInvert' }), m = r && /^AMKDD1\.([^.]+)\.(\d+)\.(\d+)\./.exec(r.data);
        if (m) { if (m[1] !== id) { id = m[1]; parts.clear(); } parts.set(Number(m[2]), r.data); setTotal(Number(m[3])); setSeen(new Map(parts)); if (parts.size === Number(m[3])) { s?.getTracks().forEach(x => x.stop()); navigator.vibrate?.(60); return; } } else if (r) setErr('Ce QR ne vient pas d’Agent MKDD.'); }
      t = setTimeout(look, 90);
    };
    navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 1280 } } }).then(async x => { if (!on) return x.getTracks().forEach(y => y.stop()); s = x; video.current!.srcObject = x; await video.current!.play().catch(() => {}); look(); }, async e => { if (!on) return; close(); mediaFail(await mediaError(e, 'camera')); });
    return () => { on = false; clearTimeout(t); s?.getTracks().forEach(x => x.stop()); };
  }, [n]);
  const go = async () => {
    setB(true); setErr('');
    try {
      const r = await call('transfer.take', [...seen.values()], code); set({ providers: r.providers, connectors: r.connectors, settings: r.settings }); close(); if (!r.settings.onboarded) await saveSettings({ onboarded: true });
      // Les listes de modèles viennent des services eux-mêmes. Un seul message, à la fin.
      const bad: string[] = []; for (const id of r.ids) { try { set({ providers: (await call('provider.connect', id, undefined)).providers }); } catch (e: any) { bad.push(`${get().providers.find(p => p.id === id)?.name ?? 'Service'} : ${e.message}`); } }
      toast('Clés importées.', bad.length ? 'info' : 'ok', [r.names.join(', ') + '.', ...bad].join(' '));
    } catch (e: any) { setErr([e.message, e.hint].filter(Boolean).join(' ')); } finally { setB(false); }
  };
  return <Modal title="Importer depuis mon ordinateur" onClose={close}><form className="qr" onSubmit={e => { e.preventDefault(); void go(); }}>
    {!full ? <><p>Sur l’ordinateur : Réglages › Modèles › Transférer vers mon téléphone. Visez le QR affiché.</p><div className="cam"><video ref={video} muted playsInline /></div><small role="status">{total > 1 ? `${seen.size} partie${seen.size > 1 ? 's' : ''} lue${seen.size > 1 ? 's' : ''} sur ${total}` : 'La caméra s’éteint dès que le QR est lu.'}</small></>
      : <><p className="msg good"><Check size={16} />QR lu.</p><Field label="Code affiché sur l’ordinateur" hint="Appuyez sur « Le téléphone l’a lu » pour le voir."><input className="code" autoFocus value={code} onChange={e => setCode(e.target.value.toUpperCase())} maxLength={10} autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="XXXX-XXXX" /></Field><div className="row"><Button type="submit" kind="main" busy={busy} disabled={code.replace(/[^A-Z0-9]/g, '').length < 8}>Importer les clés</Button><Button kind="ghost" onClick={() => again(n + 1)}><QrCode size={16} />Scanner à nouveau</Button></div></>}
    {err && <p className="msg bad" role="alert">{err}</p>}</form></Modal>;
}
