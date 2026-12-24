/** Un élément de la bibliothèque. `id` : `b:` copie d'un fichier joint, `p:` fichier d'un projet, `d:` document créé, `s:` pièce jointe d'une ancienne discussion. */
export type LibKind = 'image' | 'audio' | 'document' | 'autre';
export interface LibItem { id: string; name: string; kind: LibKind; from: 'joint' | 'discussion' | 'créé' | 'projet'; where?: string; at: number; size?: number; /** Seul le texte a été gardé. */ text?: boolean; /** Document créé, pas encore exporté. */ bare?: boolean }
export const kindOf = (n: string): LibKind => (/\.(png|jpe?g|gif|webp|bmp|avif|svg|heic|ico|tiff?)$/i.test(n) ? 'image' : /\.(mp3|m4a|wav|ogg|oga|opus|flac|aac|wma|weba|amr)$/i.test(n) ? 'audio' : /\.(pdf|docx?|xlsx?|xlsm|pptx?|csv|txt|md|rtf|odt|ods|odp|epub)$/i.test(n) ? 'document' : 'autre');
