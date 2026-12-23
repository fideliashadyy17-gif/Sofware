/** Demandes écrites par les actions de l'accueil. La première ligne sert de titre à la discussion. */
export type Criterion = 'A' | 'B' | 'C' | 'D';
export interface ExamForm { topic: string; subject: string; level: string; criteria: Criterion[]; minutes: number; lang: 'fr' | 'en'; notes: string }
export interface SiteForm { name: string; about: string; pages: 'one' | 'many'; style: 'sobre' | 'chaleureux' | 'vif'; notes: string }
export interface FixForm { name: string; mode: 'text' | 'copy'; total: number; key?: string; scanned: boolean; notes: string }

const one = (s: string) => s.replace(/\s+/g, ' ').trim(), lines = ([title, ...l]: (string | false | undefined)[]) => `${title}\n\n${l.filter(Boolean).join('\n')}`, more = (s: string) => s.trim() && `Précisions : ${s.trim()}`;
export const points = (c: Criterion[]) => (c.length ? c.length * 8 : 20);
/** Intitulés des critères de mathématiques. Dans les autres matières, la lettre suffit. */
export const MATHS: Record<Criterion, string> = { A: 'Connaissances', B: 'Modèles', C: 'Communication', D: 'Contexte réel' };
export const isMaths = (s: string) => /^\s*math/i.test(s);

export function examPrompt(f: ExamForm, files = 0): string {
  const c = [...f.criteria].sort(), who = [one(f.subject), one(f.level)].filter(Boolean).join(', ');
  return lines([
    `Crée un examen : ${one(f.topic)}${who ? ` (${who})` : ''}`,
    c.length ? `- Évalue ${c.length > 1 ? 'les critères' : 'le critère'} MYP ${c.length > 1 ? `${c.slice(0, -1).join(', ')} et ${c.at(-1)}` : c[0]} : 8 points par critère, ${points(c)} points au total. Indique le critère de chaque question.` : `- Examen classique, sans critère MYP, sur ${points(c)} points.`,
    `- Durée : ${f.minutes} minutes. Le nombre et la longueur des questions doivent être réalistes pour cette durée.`,
    f.lang === 'en' ? '- Rédige tout le document en anglais.' : '- Rédige tout le document en français.',
    '- Progression du plus simple au plus exigeant, consignes claires, barème détaillé.',
    '- Corrigé complet dans un document séparé. Vérifie tous les calculs, puis exporte le sujet et le corrigé en PDF et en Word.',
    !!files && '- Appuie-toi sur les fichiers joints pour le contenu et le niveau.', more(f.notes) && `- ${more(f.notes)}`,
  ]);
}
const STYLE = { sobre: 'sobre et élégant, beaucoup d’espace, peu de couleurs', chaleureux: 'chaleureux et accueillant, couleurs douces', vif: 'vif et contrasté, une couleur forte' };
export function sitePrompt(f: SiteForm, files = 0): string {
  return lines([
    `Crée un site : ${one(f.name) || one(f.about).slice(0, 60)}`, `- Contenu : ${f.about.trim()}`,
    f.pages === 'one' ? '- Une seule page, avec un menu qui mène à chaque partie.' : '- Plusieurs pages reliées par le même menu : une page par grande partie.', `- Style ${STYLE[f.style]}.`,
    '- Enregistre-le dans un nouveau dossier au nom clair, sans modifier les fichiers existants.', '- Il doit être parfait sur téléphone et sur ordinateur. Contrôle l’aperçu des deux avant de conclure.',
    '- N’invente ni adresse, ni téléphone, ni chiffre, ni témoignage : écris « À compléter » et donne-moi la liste à la fin.', !!files && '- Utilise le contenu des fichiers joints.', more(f.notes) && `- ${more(f.notes)}`,
  ]);
}
export function fixPrompt(f: FixForm): string {
  const src = f.scanned ? 'Les pages sont jointes en images.' : 'Le texte a été extrait du fichier : une formule ou un tableau peut y être déformé. Si un passage semble abîmé par l’extraction, signale-le au lieu de le corriger au hasard.';
  if (f.mode === 'copy') return lines([
    `Corrige la copie : ${one(f.name)}`, `- C’est le travail d’un élève. ${src}`, f.key ? `- Suis le corrigé ou le barème joint « ${one(f.key)} ».` : '- Aucun corrigé n’est joint : résous d’abord chaque question toi-même et vérifie tes calculs.',
    `- Pour chaque question : ce qui est juste, l’erreur précise, la bonne réponse et les points obtenus. Total sur ${f.total}.`, '- Termine par un court commentaire encourageant pour l’élève, avec deux conseils concrets.', '- Présente cette correction dans un nouveau document, exporté en PDF et en Word.',
    '- Si une réponse est illisible, dis-le et ne la note pas. La note est une proposition : je la validerai moi-même.', more(f.notes) && `- ${more(f.notes)}`,
  ]);
  return lines([
    `Corrige le document : ${one(f.name)}`, `- ${src}`, '- Relève les fautes de langue, les erreurs de calcul, les énoncés ambigus ou contradictoires et les barèmes dont le total est faux.',
    '- Crée une version corrigée dans un nouveau document, exportée en PDF et en Word : même langue, même ordre, même contenu. Ne change que ce qui est faux.', '- Le fichier d’origine reste intact. Signale les figures que tu n’as pas pu reprendre.',
    '- Termine par la liste des corrections : page, avant, après, et la raison en quelques mots.', more(f.notes) && `- ${more(f.notes)}`,
  ]);
}
/** Le document dépasse ce que l'agent peut lire en une fois. */
export const isCut = (text: string) => /… \[\d+ caractères masqués\] …|\[… \d+ pages non lues\]/.test(text);
