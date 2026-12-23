/** Lecture d'un PDF : nombre de pages, pages vides, page de chaque titre, texte. */
let lib: Promise<any> | undefined;
// Le lecteur est embarqué avec l'application : aucun fichier « worker » à chercher sur le disque.
// @ts-expect-error module sans types
const load = () => (lib ??= (async () => { (globalThis as any).pdfjsWorker ??= await import('pdfjs-dist/legacy/build/pdf.worker.mjs'); return import('pdfjs-dist/legacy/build/pdf.mjs'); })());
async function open(b: Buffer) { const p = await load(); return p.getDocument({ data: new Uint8Array(b), useSystemFonts: false, verbosity: 0, isEvalSupported: false }).promise; }

export async function pdfInfo(b: Buffer): Promise<{ pages: number; blank: number[]; dests: Record<string, number> }> {
  const d = await open(b);
  try {
    const dests: Record<string, number> = {}, blank: number[] = [];
    for (let i = 1; i <= d.numPages; i++) {
      const pg = await d.getPage(i), tx = await pg.getTextContent();
      if (tx.items.filter((x: any) => x.str.trim()).length <= 3 && (await pg.getOperatorList()).fnArray.length < 40) blank.push(i);
      for (const a of await pg.getAnnotations()) if (a.dest) {
        const name = typeof a.dest === 'string' ? a.dest : undefined, t = name ? await d.getDestination(name) : a.dest;
        if (name && t?.[0]) dests[decodeURIComponent(name)] = (await d.getPageIndex(t[0])) + 1;
      }
    }
    return { pages: d.numPages, blank, dests };
  } finally { await d.loadingTask?.destroy?.(); }
}
export async function pdfText(b: Buffer, maxPages = 60): Promise<string> {
  const d = await open(b);
  try { const o: string[] = []; for (let i = 1; i <= Math.min(maxPages, d.numPages); i++) { const t = await (await d.getPage(i)).getTextContent(); o.push(`— Page ${i} —\n` + t.items.map((x: any) => x.str + (x.hasEOL ? '\n' : '')).join('')); } if (d.numPages > maxPages) o.push(`[… ${d.numPages - maxPages} pages non lues]`); return o.join('\n\n'); }
  finally { await d.loadingTask?.destroy?.(); }
}
