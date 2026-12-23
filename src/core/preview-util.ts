import path from 'node:path';
import { isSensitive } from './permissions';
export { IGNORED, inside } from './util';
/** L'aperçu ne sert ni les secrets ni le dossier .git. */
export const isSensitiveServe = (rel: string) => isSensitive(rel) || rel.split(path.sep).includes('.git');
