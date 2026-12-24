/** Les mêmes phrases, dites pour un téléphone. Un seul endroit pour toute l'application. */
const WORDS: [RegExp, string | ((...m: string[]) => string)][] = [
  [/ \(Ctrl\+[^)]*\)/g, ''], [/ \(Entrée\)/g, ''], [/ \(double-clic pour renommer\)/g, ''],
  [/Redémarrer pour mettre à jour/g, 'Télécharger la mise à jour'], [/(la tâche en cours) pour redémarrer/g, '$1 avant la mise à jour'], [/est prête\.<\/b>/g, 'est disponible.</b>'], [/prête à installer/g, 'disponible'],
  [/Elle s’installera quand vous fermerez l’application/g, 'Elle restera proposée dans Réglages › Données et mises à jour'],
  [/Afficher dans l’Explorateur/g, 'Partager'], [/dans Documents › Agent Studio/g, 'dans l’application'], [/ sur votre disque/g, ' sur le téléphone'], [/sur le disque/g, 'sur le téléphone'],
  [/activez « Accès \$\{w\.acc\} » et « Autoriser les applications de bureau »/g, () => 'ouvrez « Autorisations » et permettez l’accès ${w.acc}'],
  [/Celui de Windows par défaut/g, 'Celui du téléphone'],
  [/Rien n’est modifié sur votre ordinateur/g, 'Rien n’est modifié sur votre téléphone'], [/sur cet ordinateur ou sur un autre/g, 'sur ce téléphone'], [/Reprend une sauvegarde/g, 'Reprend une sauvegarde de l’ordinateur ou du téléphone,'],
  [/Le chiffrement de Windows n’est pas disponible : la clé n’a pas été enregistrée\./g, 'Le coffre d’Android n’est pas disponible : la clé n’a pas été enregistrée.'],
  [/Ouvrez une session Windows normale, puis réessayez\./g, 'Redémarrez le téléphone, puis réessayez.'],
  [/Le chiffrement de Windows/g, 'Le coffre d’Android'], [/par Windows/g, 'par le coffre d’Android'],
  [/installer des programmes et changer des réglages de Windows/g, 'les supprimer et ouvrir des pages'],
  [/Windows bloque l’accès/g, 'Android bloque l’accès'], [/activez « Accès (au micro|à la caméra) » et « Autoriser les applications de bureau »/g, 'ouvrez Autorisations et permettez l’accès $1'],
  [/Ouvrir les paramètres Windows/g, 'Ouvrir les réglages du téléphone'], [/Vérifiez Paramètres de Windows › Système › Notifications, et le mode « Ne pas déranger »\./g, 'Vérifiez les notifications d’Agent MKDD dans les réglages du téléphone.'],
  [/Notifications de Windows/g, 'Notifications'], [/Comme Windows/g, 'Comme le téléphone'],
  [/iront dans la corbeille de Windows/g, 'seront supprimés du téléphone'], [/ira dans la corbeille de Windows/g, 'sera supprimé du téléphone'],
  [/Ouvrir avec Windows/g, 'Ouvrir avec une autre application'], [/Fermez les logiciels ouverts/g, 'Fermez les autres applications'], [/Fermez des logiciels/g, 'Fermez des applications'],
  [/Réinstallez Agent MKDD/g, 'Réinstallez l’application'], [/en haut de la fenêtre/g, 'en haut de l’écran'], [/dans la fenêtre/g, 'dans la discussion'],
  [/hors du dossier d’installation : une mise à jour/g, 'à part : une mise à jour'],
  [/(sur|de|depuis) cet ordinateur/g, '$1 ce téléphone'], [/(Sur) cet ordinateur/g, '$1 ce téléphone'], [/cet ordinateur/g, 'ce téléphone'], [/(sur|quitte pas) (votre |l’)ordinateur/g, (_, a, b) => `${a} ${b === 'votre ' ? 'votre' : 'le'} téléphone`], [/celle de l’ordinateur/g, 'celle du téléphone'],
  [/un clic/g, 'un appui'], [/Un clic/g, 'Un appui'], [/Cliquez/g, 'Appuyez'], [/double-clic/g, 'double appui'],
];
export const forPhone = (t: string) => WORDS.reduce((s, [a, b]) => s.replace(a, b as string), t);
