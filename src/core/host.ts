import type { CaptureSource } from '../shared/types';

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
  pickFiles(filter?: { name: string; extensions: string[] }): Promise<string[]>;
  saveAs(name: string): Promise<string | null>;
  /** Moteurs de transcription embarqués, du plus rapide au plus compatible. */
  whisper?: string[];
  /** Ce que Windows autorise pour le micro ou la caméra. */
  mediaStatus(kind: 'microphone' | 'camera'): string;
  openMediaSettings(kind: 'microphone' | 'camera' | 'sound'): Promise<void>;
  /** Écrans et fenêtres ouvertes. Appelé seulement après un clic de l'utilisateur, jamais par l'agent. */
  captureSources(): Promise<CaptureSource[]>;
  capture(id: string): Promise<Buffer>;
  /** Notification de Windows. Renvoie de quoi la retirer. */
  notify?(n: { title: string; body: string }, open: () => void): () => void;
  /** L'utilisateur regarde déjà l'application. */
  watching?(): boolean;
  /** Ramène la fenêtre principale devant. */
  focusMain?(): void;
  /** Application Android : ni terminal, ni commandes, ni programmes à lancer. */
  phone?: boolean;
  /** Un fichier obtenu par saveAs vient d'être écrit : le téléphone demande alors où le ranger. */
  saved?(p: string): Promise<boolean>;
  documentsDir: string;
  version: string;
}
