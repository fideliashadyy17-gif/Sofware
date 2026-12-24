# Agent MKDD

Agent IA autonome pour Windows 10 et 11, et pour Android : il planifie, code, exécute, vérifie, crée des sites et des examens, avec votre accord pour chaque action sensible.

## Installer

1. Ouvrez l'onglet **Releases** du dépôt et téléchargez `Agent-MKDD-Installation-x.y.z.exe`. Avant la première publication, le fichier se trouve dans **Actions** › dernière exécution réussie › **Agent-MKDD-Installation**. Ensuite, l'application propose elle-même **Redémarrer pour mettre à jour**.
2. Lancez-le. L'installateur n'est pas signé : si Windows affiche « Windows a protégé votre ordinateur », choisissez **Informations complémentaires**, puis **Exécuter quand même**.
3. Indiquez votre nom, puis collez votre clé API ([Arena](https://platform.arena.ai/dashboard/keys), [OpenRouter](https://openrouter.ai/keys) ou un autre service). **Tester** vérifie la connexion, **Ajouter** l'enregistre.

Chaque compte Windows part de zéro : l'installateur ne contient ni nom, ni clé, ni discussion.

Vos discussions, documents et réglages sont dans `%APPDATA%\Agent Studio\donnees`. Les mises à jour et la désinstallation n'y touchent pas. Vos projets sont dans `Documents\Agent Studio`.

## Installer sur Android

1. Sur le téléphone (Android 8 ou plus récent), ouvrez l'onglet **Releases** et téléchargez `Agent-MKDD-Android-x.y.z.apk`.
2. Ouvrez-le. Android demande d'autoriser votre navigateur à installer des applications : acceptez, puis **Installer**.
3. Indiquez votre nom, puis **Importer depuis mon ordinateur**. Sur le PC : **Réglages › Modèles › Transférer vers mon téléphone**. Visez le QR, appuyez sur **Le téléphone l'a lu**, puis tapez le code affiché. Vous pouvez aussi coller une clé à la main.

Le QR est chiffré, valable 5 minutes, et ne passe par aucun serveur. Les mises à jour s'installent par-dessus, sans perte. Désinstaller l'application efface ses données : exportez d'abord une sauvegarde.

Absents sur téléphone, car Android ne les permet pas : terminal et commandes, serveurs de développement, contrôle des programmes, capture d'écran, ajout d'un dossier entier, mini-fenêtre et raccourcis clavier, connecteurs MCP lancés par une commande (ceux par adresse web fonctionnent).

## Actions, voix et pièces jointes

- **Actions de l'accueil** : créer un examen, créer un site, résumer un audio, corriger un PDF ou une copie d'élève. Elles sont aussi dans la recherche `Ctrl K`.
- **Dictée** (`Ctrl Maj D`) : au premier clic sur le micro, choisissez comment transcrire. « Précise » se télécharge une fois (190 Mo), puis fonctionne hors ligne. Pour essayer votre micro : **Réglages › Voix**.
- **Joindre** (trombone) : image, PDF, Word, Excel, dossier, capture d'écran, photo ou audio. Cliquez sur une pièce pour la voir avant l'envoi.

## Mini-fenêtre, documents et sauvegarde

- **Mini-fenêtre** (`Ctrl Alt Espace`, modifiable dans **Réglages › Mini-fenêtre et alertes**) : elle s'ouvre par-dessus les autres logiciels. Agent MKDD doit être ouvert, même réduit. Elle reste où vous la posez, à la taille que vous lui donnez.
- **Bibliothèque** (menu de gauche) : tous les fichiers, images, audios et documents ajoutés ou créés. Recherchez, filtrez, ouvrez, réutilisez ou supprimez (corbeille de Windows, après confirmation).
- **Retoucher un document** : surlignez un passage dans **Documents › Relire**, puis choisissez « Plus facile », « Plus difficile », « Refaire » ou écrivez une remarque. Rien ne change avant « Garder ». **Annuler** remet l'ancien texte.
- **Banque de questions** : dans un document, **Ouvrir › Ajouter à la banque**. Dans l'onglet **Banque** (`Ctrl 7`), cherchez, cochez, puis composez un examen avec son corrigé.
- **Sauvegarde** : **Réglages › Données et mises à jour**. Le fichier contient discussions, documents et banque, sans les clés API. Restaurer ajoute ce qui manque et n'efface rien.

## Contrôler l'agent

- **Ajouter une API** : une seule case. Le service est reconnu d'après la forme de la clé ; sinon l'application vous demande lequel, sans rien envoyer.
- **Pause, Continuer, Arrêter** (`Ctrl Maj P`, `Ctrl .`) : en pause, l'action déjà lancée se termine, rien d'autre ne démarre, et vous pouvez ajouter une remarque.
- **Niveau d'accès**, en haut de la fenêtre :

| Niveau | Ce que fait l'agent |
| --- | --- |
| Demander (par défaut) | Il demande avant chaque action sensible. |
| Partiel | Il lit, écrit et lance des commandes simples dans les dossiers choisis. Ailleurs, il demande. |
| Total | Il agit sans demander, sauf pour ce qui est sans retour. |

Effacer définitivement, formater, publier et modifier une base sont confirmés à tous les niveaux.

## Publier une version

**Règle : ne jamais fusionner vers `main` sans le « oui » du propriétaire.** Voir `AGENTS.md`.


Validez vos changements sur `main`. GitHub Actions fait le reste :

1. Il prend le numéro suivant (1.0.1, 1.0.2…). Pour un saut, écrivez par exemple `1.1.0` dans `package.json`.
2. Il lance les tests, construit l'installateur et l'essaie sous Windows : mise à jour depuis la version précédente, données et clé comparées avant et après.
3. Il publie seulement si tout a réussi, puis vérifie que la version précédente se met à jour depuis GitHub. Sinon, il retire la nouvelle version des mises à jour.

Un envoi qui ne modifie que des fichiers `.md` ne crée pas de version. Pour suspendre les publications, mettez `PUBLICATION` à `non` dans `.github/workflows/windows.yml`. Le dépôt des installateurs est indiqué à la fin de `electron-builder.yml`.

## Développer

```
npm install
npm run dev        # application Electron
npm test           # noyau, documents, connecteurs
npm run ui-check -- captures   # parcours complet de l'interface
node scripts/work-check.mjs captures   # retouche, banque, sauvegarde
node scripts/mini-check.mjs captures   # mini-fenêtre et notifications
npm run dist       # installateur, sous Windows
```

| Dossier | Contenu |
| --- | --- |
| `src/core` | Agent, outils, autorisations, modèles, documents, connecteurs. Indépendant d'Electron. |
| `src/main` | Fenêtre, pont sécurisé, mises à jour. |
| `src/renderer` | Interface React. |
| `src/harness` | Banc d'essai avec un faux service d'IA. |
| `scripts/win-e2e.mjs` | Essai de l'installateur : usage, mise à jour, désinstallation. |

## Sécurité

- Les clés sont chiffrées par Windows (safeStorage). Elles ne sont ni affichées, ni journalisées, ni exportées.
- Les actions sans retour sont reconnues en lisant la commande et les scripts qu'elle lance. Ce contrôle n'est pas infaillible : une commande inhabituelle peut lui échapper.
- Une commande lancée en accès partiel démarre dans le dossier choisi, mais elle garde vos droits Windows : ce n'est pas un bac à sable.
- Ce que l'agent lit dans un fichier, une page ou un connecteur est balisé comme une donnée. Il a pour consigne de ne jamais y obéir.
- Une commande autorisée s'exécute avec vos droits Windows : lisez-la avant d'accepter. L'annulation couvre les fichiers modifiés par l'agent, pas les effets d'une commande.
