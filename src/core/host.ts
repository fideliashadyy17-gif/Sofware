/** Ce que la plateforme (Electron ou banc d'essai) fournit au noyau. */
export interface PageReport { url: string; title: string; text: string; errors: string[]; overflowX: boolean; screenshot?: string }

export interface Host {
  fetch: typeof fetch;
  /** Chiffrement lié au compte Windows (safeStorage/DPAPI). */
  encrypt(s: string): Buffer;
  decrypt(b: Buffer): string;
  canEncrypt(): boolean;
  htmlToPdf(html: string): Promise<{ pdf: Buffer; overflow: string[] }>;
  svgToPng(svg: string, width: number, height: number): Promise<Buffer>;
  inspectPage(url: string, size: { width: number; height: number; mobile: boolean }): Promise<PageReport>;
  openPath(p: string): Promise<void>;
  openExternal(url: string): Promise<void>;
  showInFolder(p: string): void;
  trash(p: string): Promise<void>;
  pickFolder(): Promise<string | null>;
  pickFiles(): Promise<string[]>;
  saveAs(name: string): Promise<string | null>;
  documentsDir: string;
  version: string;
}
