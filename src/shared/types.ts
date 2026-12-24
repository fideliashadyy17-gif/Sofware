/** Types partagés entre le noyau, Electron et l'interface. */
export type ProviderKind = 'openai' | 'anthropic';

export interface ModelInfo {
  id: string;
  name?: string;
  /** Prix en dollars par million de jetons. Absent = prix inconnu. */
  inPrice?: number;
  outPrice?: number;
  context?: number;
  /** Le service annonce que ce modèle comprend l'audio. */
  audio?: boolean;
}

export interface Provider {
  id: string;
  name: string;
  kind: ProviderKind;
  baseUrl: string;
  builtin?: boolean;
  models: ModelInfo[];
  hasKey: boolean;
  /** Service reconnu (voir services.ts). */
  service?: string;
  /** Dernier test de connexion réussi. */
  testedAt?: number;
}

export interface ModelRef { providerId: string; model: string }

export type ThemeId = 'cahier' | 'sousbois' | 'ardoise' | 'nuit' | 'grenat' | 'auto';

export interface Settings {
  appName: string;
  logo?: string;
  theme: ThemeId;
  reduceMotion: boolean;
  userName: string;
  school: string;
  /** Derniers choix des actions de l'accueil, pour ne pas les ressaisir. */
  quick?: { exam?: { subject: string; level: string; criteria: ('A' | 'B' | 'C' | 'D')[]; minutes: number; lang: 'fr' | 'en' }; site?: { pages: 'one' | 'many'; style: 'sobre' | 'chaleureux' | 'vif' } };
  model: ModelRef;
  reviewModel?: ModelRef;
  team: boolean;
  maxSteps: number;
  budget: { taskUsd: number; monthUsd: number; taskTokens: number };
  /** `chosen` : l'utilisateur a choisi lui-même son moteur. `mic` : micro préféré. */
  voice: { engine: 'windows' | 'api' | 'local'; lang: 'fr-FR' | 'en-US'; providerId?: string; model: string; localModel?: 'base' | 'small'; mic?: string; chosen?: boolean };
  onboarded: boolean;
  /** Mini-fenêtre. Absent : valeurs de shortcut.ts. */
  mini?: { on: boolean; shortcut: string };
  /** Notifications de Windows. Absent : activées. */
  notify?: { done: boolean; ask: boolean };
}

export interface Project {
  id: string;
  name: string;
  path: string;
  instructions: string;
  memory: string[];
  createdAt: number;
  openedAt: number;
}

export interface PlanTask { id: string; title: string; status: 'todo' | 'doing' | 'done' }

export interface Attachment {
  name: string;
  kind: 'image' | 'text';
  mime: string;
  /** base64 pour une image, texte extrait pour un document. */
  data: string;
  /** Origine, pour l'icône et l'aperçu. */
  from?: 'folder' | 'audio' | 'screen' | 'camera';
  /** PDF sans texte : ses pages sont des images. */
  scanned?: boolean;
  /** Élément de la bibliothèque dont elle vient. */
  lib?: string;
}

export interface Usage { input: number; output: number; cost: number; /** Jetons dont le prix est inconnu. */ unpriced: number }

export type AgentRole = 'main' | 'review';

export type Item =
  | { id: string; type: 'user'; text: string; attachments?: Attachment[]; ts: number }
  | { id: string; type: 'assistant'; text: string; streaming?: boolean; role: AgentRole; ts: number }
  | { id: string; type: 'tool'; name: string; title: string; detail?: string; status: 'running' | 'ok' | 'error' | 'denied' | 'skipped'; output?: string; image?: string; role: AgentRole; ts: number; ms?: number }
  | { id: string; type: 'notice'; level: 'info' | 'warn' | 'error'; text: string; hint?: string; code?: string; url?: string; ts: number }
  | { id: string; type: 'review'; approved: boolean; text: string; problems: string[]; ts: number }
  | { id: string; type: 'document'; docId: string; version: number; title: string; ts: number }
  | { id: string; type: 'summary'; usage: Usage; ms: number; changes: number; ts: number };

export type Part = { type: 'text'; text: string } | { type: 'image'; mime: string; data: string };
export interface ToolCall { id: string; name: string; args: string }
export type LlmMessage =
  | { role: 'user'; content: Part[] }
  | { role: 'assistant'; text: string; toolCalls: ToolCall[] }
  | { role: 'tool'; callId: string; name: string; text: string };

export interface Session {
  id: string;
  projectId: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  items: Item[];
  llm: LlmMessage[];
  plan: PlanTask[];
  usage: Usage;
}
export interface SessionMeta { id: string; projectId: string; title: string; updatedAt: number; cost: number; tokens: number }

export type PermAction = 'read' | 'write' | 'command' | 'app' | 'web' | 'connector';
export type Danger = 'delete' | 'install' | 'system' | 'publish' | 'database' | 'opaque' | 'sensitive';
export type Decision = 'once' | 'project' | 'deny';

export interface PermissionRequest {
  id: string;
  sessionId: string;
  projectId: string;
  action: PermAction;
  title: string;
  detail: string;
  /** Présent = la décision ne peut jamais être mémorisée. */
  danger?: Danger;
  /** Sans retour possible : confirmé même en accès « Total ». */
  final?: boolean;
  key: string;
  label: string;
}
export interface Grant { id: string; projectId: string; action: PermAction; key: string; label: string; createdAt: number }

/** « ask » : tout est demandé. « partial » : libre dans les dossiers choisis. « full » : tout sauf l'irréversible. */
export type AccessMode = 'ask' | 'partial' | 'full';
export interface Access { mode: AccessMode; folders: string[] }
/** « pending » : une action déjà lancée se termine. « on » : rien ne tourne. */
export interface PauseState { sessionId: string; state: 'off' | 'pending' | 'on'; doing?: string }

export interface Question { id: string; sessionId: string; question: string; options: string[] }

export interface JournalEntry { ts: number; sessionId?: string; projectId?: string; kind: string; text: string; result: 'ok' | 'error' | 'denied' | 'info' }

export interface FileChange {
  id: string; sessionId: string; projectId: string; runId: string; path: string;
  before: string | null; after: string | null; ts: number; undone: boolean; via: 'outil' | 'commande' | 'utilisateur' | 'terminal';
}

export interface FileNode { name: string; path: string; dir: boolean; size?: number }

export interface McpServer {
  id: string; name: string; transport: 'stdio' | 'http'; command?: string; args?: string[]; url?: string; enabled: boolean;
  envKeys?: string[];
}
export interface McpState { id: string; status: 'off' | 'connecting' | 'on' | 'error'; error?: string; tools: { name: string; description?: string; readOnly: boolean; destructive?: boolean }[] }

export interface ConnectorState { id: 'github' | 'vercel' | 'supabase'; connected: boolean; account?: string }

export interface UpdateState { status: 'idle' | 'checking' | 'none' | 'available' | 'downloading' | 'ready' | 'error' | 'unsupported'; version?: string; percent?: number; error?: string }

export interface PublicError { code: string; message: string; hint?: string; url?: string }

// ───────────────────────── Documents ─────────────────────────
export type DocKind = 'myp' | 'manuel' | 'fiche' | 'libre';
export type Criterion = 'A' | 'B' | 'C' | 'D';

export type Diagram =
  | { type: 'plot'; functions?: { expr: string; label?: string }[]; points?: { x: number; y: number; label?: string }[]; xRange: [number, number]; yRange: [number, number]; xLabel?: string; yLabel?: string }
  | { type: 'bar' | 'line' | 'pie'; labels: string[]; series: { name?: string; values: number[] }[]; xLabel?: string; yLabel?: string }
  | { type: 'geometry'; points: Record<string, [number, number]>; segments?: [string, string, string?][]; polygons?: string[][]; circles?: { center: string; radius: number; label?: string }[]; rightAngles?: [string, string, string][]; angles?: { at: [string, string, string]; label: string }[]; hiddenPoints?: string[] }
  | { type: 'flow'; nodes: { id: string; label: string; shape?: 'box' | 'round' | 'diamond' }[]; edges: { from: string; to: string; label?: string }[] }
  | { type: 'svg'; svg: string };

export interface Check { expr: string; expected: string; tolerance?: number }

export interface QuestionPart { label?: string; text: string; marks?: number; lines?: number; answer?: string; marking?: string; checks?: Check[] }

export type Block =
  | { type: 'text'; text: string }
  | { type: 'formula'; latex: string; caption?: string }
  | { type: 'table'; headers: string[]; rows: string[][]; caption?: string }
  | { type: 'diagram'; diagram: Diagram; caption?: string; width?: number }
  | { type: 'image'; path: string; caption?: string; width?: number }
  | { type: 'callout'; style: 'definition' | 'exemple' | 'astuce' | 'attention' | 'info'; title?: string; text: string }
  | { type: 'question'; criterion?: Criterion; text: string; marks?: number; lines?: number; answer?: string; marking?: string; checks?: Check[]; parts?: QuestionPart[] }
  | { type: 'pagebreak' };

export interface Section { id: string; title: string; level?: 1 | 2; criterion?: Criterion; blocks: Block[] }

export interface DocSpec {
  kind: DocKind; lang: 'fr' | 'en'; title: string; subtitle?: string; subject?: string; level?: string;
  author?: string; school?: string; date?: string; duration?: string; totalMarks?: number;
  instructions?: string[]; criterionNames?: Partial<Record<Criterion, string>>;
  cover?: boolean; toc?: boolean; logo?: string; accent?: string;
  sections: Section[];
}

export interface DocIssue { level: 'error' | 'warn' | 'info'; where?: string; text: string }
export interface DocReport { ok: boolean; checked: number; passed: number; pages: number; answerPages?: number; issues: DocIssue[] }
export interface DocVersion { n: number; ts: number; note: string; files: string[]; report: DocReport }
export interface DocMeta { id: string; projectId: string; sessionId?: string; title: string; kind: DocKind; lang: 'fr' | 'en'; createdAt: number; updatedAt: number; versions: DocVersion[]; dirty: boolean }
/** Question enregistrée. Les blocs qui précèdent la question sont ses données : figure, tableau, texte. */
export interface BankItem { id: string; subject: string; level: string; chapter: string; criterion?: Criterion; lang: 'fr' | 'en'; blocks: Block[]; marks: number; source?: string; createdAt: number; updatedAt: number }
/** Questions d'un document, prêtes à être ajoutées. */
export interface BankOffer { subject: string; level: string; questions: { target: DocTarget; text: string; marks: number; criterion?: Criterion; context: string[]; known: boolean }[] }
/** Contenu d'une sauvegarde, montré avant toute restauration. */
export interface BackupInfo { token: string; file: string; date?: number; sessions: number; documents: number; questions: number; newer: { sessions: number; documents: number; questions: number }; projects: string[]; settings: boolean }
export interface RestoreResult { sessions: number; documents: number; questions: number; settings: boolean; files: number; copy: string }
/** Un élément précis d'un document : un bloc, ou une partie d'une question. */
export interface DocTarget { section: string; block: number; part?: number }
export type TouchMode = 'easier' | 'harder' | 'redo' | 'remark';
/** Une proposition de remplacement. Le document ne change qu'après l'accord de l'utilisateur. */
export interface Proposal { id: string; docId: string; label: string; before: string; after: string; notes: string[]; checked: number; passed: number; cost?: number }
export interface DocDiff { sectionId: string; title: string; status: 'same' | 'added' | 'removed' | 'changed'; parts: { text: string; op: 'same' | 'add' | 'del' }[] }

/** Ce qui est disponible pour transcrire la voix. */
export interface SpeechState {
  /** Le moteur choisi peut servir tout de suite. */
  ready: boolean;
  /** Le moteur local est présent dans l'installation. */
  local: boolean;
  /** Dernière transcription faite sur cet ordinateur, pour comprendre une lenteur. */
  last?: { engine: string; model: 'base' | 'small'; audio: number; took: number };
  models: { id: 'base' | 'small'; installed: boolean }[];
  windows: string[];
  services: { providerId: string; name: string; model: string; how: 'file' | 'chat' }[];
  downloading?: { id: 'base' | 'small'; done: number };
}
export interface CaptureSource { id: string; name: string; kind: 'screen' | 'window'; thumb: string }

/** Où aller dans la fenêtre principale. */
export interface Goto { session?: string; tab?: string; docId?: string; settings?: string }
export interface MiniState { on: boolean; shortcut: string; /** Le raccourci répond réellement. */ ok: boolean }

/** Événements poussés vers l'interface. */
export interface Events {
  item: { sessionId: string; item: Item };
  delta: { sessionId: string; itemId: string; text: string };
  session: SessionMeta;
  plan: { sessionId: string; plan: PlanTask[] };
  usage: { sessionId: string; usage: Usage; run: Usage };
  /** `end` : comment la tâche s'est terminée. « stopped » : arrêtée par l'utilisateur. */
  run: { sessionId: string; running: boolean; phase?: string; end?: 'ok' | 'error' | 'stopped' };
  pause: PauseState;
  access: Access;
  permission: PermissionRequest;
  permissionDone: { id: string };
  question: Question;
  questionDone: { id: string };
  changes: { sessionId: string };
  files: { projectId: string };
  document: DocMeta;
  preview: { projectId: string; url: string };
  proc: { id: string; projectId: string; command: string; running: boolean; url?: string };
  procData: { id: string; data: string };
  term: { id: string; data: string };
  termExit: { id: string };
  mcp: McpState;
  /** « work » : transcription en cours, `s` secondes écoulées sur `of` estimées, `max` au plus. */
  speech: { type: 'download' | 'installed' | 'stopped'; id: 'base' | 'small'; done?: number } | { type: 'work'; s: number; of?: number; max: number } | { type: 'worked' };
  update: UpdateState;
  /** Demande adressée à la fenêtre principale (« open ») ou à la mini-fenêtre qui réapparaît (« shown »). */
  command: { name: 'shown' } | ({ name: 'open' } & Goto);
  bank: { count: number };
  library: object;
}
