/** Mini-fenêtre : une demande rapide, par-dessus les autres logiciels. Elle partage tout avec la grande fenêtre. */
import { Maximize2, SquarePen, X } from 'lucide-react';
import { MotionConfig } from 'motion/react';
import { useEffect, useRef } from 'react';
import { useTheme, Toasts } from './app';
import { dropped, PreviewDialog } from './attach';
import { AudioDialog, SpeechSetup } from './audio-ui';
import { call } from './bridge';
import { Chat } from './chat';
import { boot, newSession, project, set, stop, useApp } from './store';
import { Button, Icon, Logo } from './ui';
import { toggleVoice } from './voice';

const hide = () => void call('mini.hide').catch(() => {});
export function Mini() {
  const s = useApp(), box = useRef<HTMLDivElement>(null), m = s.providers.find(p => p.id === s.settings?.model.providerId)?.models.find(x => x.id === s.settings.model.model), dialog = !!(s.preview || s.audio || s.speechSetup), tall = !!s.sessionId || dialog, busy = s.sessionId ? s.running[s.sessionId] !== undefined : false;
  useTheme(); useEffect(() => { void boot(); }, []);
  // La fenêtre grandit avec la conversation et se réduit quand elle est vide.
  const sent = useRef('');
  useEffect(() => { const e = box.current; if (!e) return; const f = () => { const h = tall ? 600 : Math.max(Math.ceil(e.getBoundingClientRect().height), s.toasts.length ? 250 : 0), k = `${h} ${tall}`; if (k === sent.current) return; sent.current = k; void call('mini.size', h, tall).catch(() => {}); }; f(); const o = new ResizeObserver(f); o.observe(e); return () => o.disconnect(); }, [tall, s.ready, s.toasts.length]);
  // Les réglages s'ouvrent dans la grande fenêtre.
  useEffect(() => { if (!s.settingsTab) return; const settings = s.settingsTab; set({ settingsTab: null }); void call('window.main', { settings }).catch(() => {}); }, [s.settingsTab]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented && !document.querySelector('dialog[open]')) return hide(); if (!e.ctrlKey || e.altKey) return; const k = e.key.toLowerCase(); if (k === 'n') { e.preventDefault(); newSession(); } else if (k === '.') { e.preventDefault(); stop(); } else if (k === 'd' && e.shiftKey) { e.preventDefault(); void toggleVoice(); } };
    const over = (e: DragEvent) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); }, drop = (e: DragEvent) => { if (!e.dataTransfer?.types.includes('Files')) return; e.preventDefault(); dropped(e.dataTransfer); };
    addEventListener('keydown', key); addEventListener('dragover', over); addEventListener('drop', drop); return () => { removeEventListener('keydown', key); removeEventListener('dragover', over); removeEventListener('drop', drop); };
  }, []);
  if (!s.ready) return <div className="mini" ref={box}>{s.fatal && <p className="sub">{s.fatal}</p>}</div>;
  if (!s.settings.onboarded) return <div className="mini" ref={box}><div className="mini-first"><p>Terminez d’abord l’installation dans la grande fenêtre.</p><Button kind="main" onClick={() => void call('window.main')}>Ouvrir Agent Studio</Button></div></div>;
  return <MotionConfig reducedMotion={s.settings.reduceMotion ? 'always' : 'user'}><div className={`mini ${tall ? 'tall' : ''}`} ref={box}>
    <header><Logo src={s.settings.logo} size={18} /><b>{s.sessions.find(x => x.id === s.sessionId)?.title ?? s.settings.appName}</b><small>{project(s)?.name}{m && `, ${m.name ?? m.id}`}</small>
      {s.sessionId && <Icon label="Nouvelle demande (Ctrl+N)" onClick={newSession}><SquarePen size={16} /></Icon>}{busy && <button type="button" className="stop" onClick={stop}>Arrêter</button>}<Icon label="Ouvrir dans Agent Studio" onClick={() => void call('window.main', { session: s.sessionId ?? undefined })}><Maximize2 size={16} /></Icon><Icon label="Fermer (Échap)" onClick={hide}><X size={16} /></Icon></header>
    <Chat mini />{s.preview && <PreviewDialog />}{s.speechSetup && <SpeechSetup />}{s.audio && <AudioDialog />}<Toasts /></div></MotionConfig>;
}
