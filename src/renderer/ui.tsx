import { X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useId, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';

type B = ButtonHTMLAttributes<HTMLButtonElement> & { kind?: 'main' | 'soft' | 'ghost' | 'danger'; small?: boolean; busy?: boolean };
export function Button({ kind = 'soft', small, busy, className = '', children, disabled, ...p }: B) { return <button type="button" {...p} disabled={disabled || busy} aria-busy={busy} className={`btn ${kind} ${small ? 'small' : ''} ${className}`}>{busy && <i className="spin" />}{children}</button>; }
export function Icon({ label, children, className = '', ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) { return <button type="button" aria-label={label} title={label} {...p} className={`icon ${className}`}>{children}</button>; }

export function Modal({ title, onClose, children, wide, footer }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean; footer?: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null), id = useId(), close = useRef(onClose); close.current = onClose;
  useEffect(() => { const d = ref.current!; const back = document.activeElement as HTMLElement | null; d.showModal(); /* sinon la croix serait choisie, et la touche Espace fermerait la fenêtre */ d.querySelector<HTMLElement>('[data-focus]')?.focus(); return () => { d.close(); back?.focus?.(); }; }, []);
  return <dialog ref={ref} aria-labelledby={id} className={`modal ${wide ? 'wide' : ''}`} onCancel={e => { e.preventDefault(); close.current(); }} onMouseDown={e => { if (e.target === ref.current) close.current(); }}>
    <motion.div className="modal-in" initial={{ opacity: 0, y: 14, scale: 0.985 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ duration: 0.2, ease: [0.2, 0.8, 0.2, 1] }}>
      <header><h2 id={id}>{title}</h2><Icon label="Fermer" onClick={onClose}><X size={18} /></Icon></header><div className="modal-body">{children}</div>{footer && <footer>{footer}</footer>}
    </motion.div></dialog>;
}
export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) { return <label className="field"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>; }
export function Toggle({ on, onChange, label, hint }: { on: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) { return <label className="toggle"><span><b>{label}</b>{hint && <small>{hint}</small>}</span><input type="checkbox" role="switch" checked={on} onChange={e => onChange(e.target.checked)} /><i /></label>; }
export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { id: T; label: ReactNode; title?: string }[]; onChange: (v: T) => void; label: string }) { return <div className="seg" role="group" aria-label={label}>{options.map(o => <button key={o.id} type="button" title={o.title} aria-label={o.title} aria-pressed={o.id === value} onClick={() => onChange(o.id)}>{o.label}</button>)}</div>; }
export function Empty({ title, children }: { title: string; children?: ReactNode }) { return <div className="empty"><b>{title}</b>{children && <p>{children}</p>}</div>; }

/** Menu déroulant : se ferme au clic extérieur ou avec Échap. Il s'affiche au-dessus de tout, du côté où il tient en entier ; sinon il défile. */
export function Pop({ button, children, align = 'left', className = '' }: { button: (o: { open: boolean; toggle: () => void }) => ReactNode; children: (close: () => void) => ReactNode; align?: 'left' | 'right'; className?: string }) {
  const [open, set] = useState(false), ref = useRef<HTMLDivElement>(null), box = useRef<HTMLDivElement>(null), up = /\bup\b/.test(className);
  useLayoutEffect(() => {
    const b = box.current; if (!open || !b) return; b.showPopover?.();
    const place = () => { const r = ref.current!.getBoundingClientRect(), gap = 8; b.style.maxHeight = 'none'; const h = b.offsetHeight, w = b.offsetWidth, over = r.top - gap * 2, under = innerHeight - r.bottom - gap * 2, top = up ? h <= over || over >= under : h > under && over > under, room = Math.max(120, top ? over : under), real = Math.min(h, room); b.style.maxHeight = `${room}px`; b.style.top = `${Math.max(gap, top ? r.top - gap - real : r.bottom + gap - 2)}px`; b.style.left = `${Math.max(gap, Math.min(align === 'right' ? r.right - w : r.left, innerWidth - w - gap))}px`; };
    place(); const o = new ResizeObserver(place); o.observe(b); addEventListener('resize', place); addEventListener('scroll', place, true); return () => { o.disconnect(); removeEventListener('resize', place); removeEventListener('scroll', place, true); };
  }, [open]);
  useEffect(() => { if (!open) return; const out = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) set(false); }, key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); set(false); ref.current?.querySelector('button')?.focus(); } }; addEventListener('mousedown', out); addEventListener('keydown', key, true); return () => { removeEventListener('mousedown', out); removeEventListener('keydown', key, true); }; }, [open]);
  return <div className="pop" ref={ref}>{button({ open, toggle: () => set(o => !o) })}<AnimatePresence>{open && <motion.div ref={box} popover="manual" className={`pop-in ${align} ${className}`} initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.14 }}>{children(() => set(false))}</motion.div>}</AnimatePresence></div>;
}
/** Bouton en deux temps pour les actions sans retour. */
export function Sure({ children, ask, onYes, small = true }: { children: ReactNode; ask: string; onYes: () => void; small?: boolean }) { const [a, set] = useState(false); useEffect(() => { if (!a) return; const t = setTimeout(() => set(false), 4000); return () => clearTimeout(t); }, [a]); return <Button small={small} kind={a ? 'danger' : 'ghost'} onClick={() => { if (a) { set(false); onYes(); } else set(true); }}>{a ? ask : children}</Button>; }

export const Mark = ({ size = 28 }: { size?: number }) => <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="15" fill="var(--accent)" /><path d="M19 0v64" stroke="var(--rule)" strokeWidth="3.5" /><path d="M30 20l14 12-14 12" fill="none" stroke="var(--on-accent)" strokeWidth="6.5" strokeLinecap="round" strokeLinejoin="round" /></svg>;
export const Logo = ({ src, size = 28 }: { src?: string; size?: number }) => (src ? <img src={src} alt="" style={{ width: size, height: size, objectFit: 'contain', borderRadius: size / 5 }} /> : <Mark size={size} />);

export const money = (n: number) => (n > 0 && n < 0.01 ? 'moins de 0,01 $' : `${n.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} $`);
export const count = (n: number) => (n >= 1e6 ? `${(n / 1e6).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} M` : n >= 10_000 ? `${Math.round(n / 1000)} k` : n.toLocaleString('fr-FR'));
export const ago = (t: number) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'à l’instant' : m < 60 ? `il y a ${m} min` : m < 1440 ? `il y a ${Math.round(m / 60)} h` : new Date(t).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }); };
export const toBase64 = (f: Blob) => new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1] ?? ''); r.onerror = () => rej(new Error('Fichier illisible.')); r.readAsDataURL(f); });
