import * as pdfjs from 'pdfjs-dist';
import worker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { useEffect, useRef, useState } from 'react';
import { Empty } from './ui';
pdfjs.GlobalWorkerOptions.workerSrc = worker;
/** Affiche toutes les pages, dessinées seulement quand elles approchent de l'écran. */
export function PdfView({ data }: { data: string }) {
  const box = useRef<HTMLDivElement>(null), [err, setErr] = useState('');
  useEffect(() => {
    const el = box.current!; let dead = false; el.replaceChildren(); setErr('');
    const task = pdfjs.getDocument({ data: Uint8Array.from(atob(data), c => c.charCodeAt(0)), isEvalSupported: false } as any);
    const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { io.unobserve(e.target); (e.target as any).draw(); } }), { root: el.closest('.ed,.docview'), rootMargin: '900px' });
    task.promise.then(async d => { for (let i = 1; i <= d.numPages && !dead; i++) { const p = await d.getPage(i), v = p.getViewport({ scale: 1 }), c = document.createElement('canvas'); c.style.aspectRatio = `${v.width}/${v.height}`; c.setAttribute('role', 'img'); c.setAttribute('aria-label', `Page ${i} sur ${d.numPages}`); (c as any).draw = () => { const k = (Math.max(300, c.clientWidth) / v.width) * Math.min(2, devicePixelRatio || 1), w = p.getViewport({ scale: k }); c.width = Math.floor(w.width); c.height = Math.floor(w.height); p.render({ canvas: c, viewport: w } as any).promise.catch(() => {}); }; if (dead) return; el.append(c); io.observe(c); } }).catch(e => { if (!dead) setErr(String(e?.message ?? e)); });
    return () => { dead = true; io.disconnect(); void task.destroy(); };
  }, [data]);
  return err ? <Empty title="PDF illisible">{err}</Empty> : <div className="pdf" ref={box} />;
}
/** Pages d'un PDF scanné, en images. */
export async function pdfImages(data: string, max: number) {
  const task = pdfjs.getDocument({ data: Uint8Array.from(atob(data), c => c.charCodeAt(0)), isEvalSupported: false } as any), d = await task.promise, pages: string[] = [];
  try { for (let i = 1; i <= Math.min(max, d.numPages); i++) { const p = await d.getPage(i), v = p.getViewport({ scale: 1 }), w = p.getViewport({ scale: 1500 / Math.max(v.width, v.height) }), c = document.createElement('canvas'); c.width = Math.floor(w.width); c.height = Math.floor(w.height); await p.render({ canvas: c, viewport: w } as any).promise; pages.push(c.toDataURL('image/jpeg', 0.85).split(',')[1]); } return { pages, total: d.numPages }; } finally { void task.destroy(); }
}
