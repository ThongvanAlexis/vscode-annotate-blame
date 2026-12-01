# Ce que l'API de VS Code permet (et ne permet pas)

Constats faits le 2026-12-01 sur VS Code 1.148.0, Windows 10. Une partie a été vérifiée dans le code
installé (`%LOCALAPPDATA%\Programs\Microsoft VS Code\<commit>\resources\app\out\`), le reste dans un
vrai VS Code piloté par `npm run test:integration`.

## La marge

Une extension ne peut pas écrire de texte dans la vraie gouttière : `gutterIconPath` n'accepte que
des images. La marge est donc une décoration `before` posée en colonne 0 de chaque ligne
(`DecorationRenderOptions.before`), comme le fait GitLens :

- `contentText` porte le texte de la ligne. VS Code l'écrit dans un pseudo-élément CSS `::before`
  (`content:'…'`), où les espaces seraient fusionnés : ils sont remplacés par des espaces
  insécables (U+00A0).
- `width` en `ch` donne une largeur fixe (VS Code ajoute alors `display:inline-block`). Avec une
  police à chasse fixe et un texte toujours de la même longueur, le code reste aligné.
- Couleurs du thème par `ThemeColor`, déclarées dans `contributes.colors` avec des valeurs par
  défaut qui renvoient à des couleurs existantes (`editorLineNumber.foreground`…).
- Seule la première ligne de `contentText` est utilisée ; VS Code échappe `'` et `\`.

## Survol d'une ligne : fonctionne

Il n'y a pas d'événement « souris sur une ligne » ni « souris sur une décoration ». Un
`HoverProvider` est appelé quand la souris s'arrête sur une position, après `editor.hover.delay`.
Le fournisseur s'en sert comme signal : la souris posée n'importe où sur une ligne, code ou marge,
surligne toutes les lignes du commit de cette ligne (choix de l'utilisateur : au départ, seule la
marge réagissait). **Vérifié** : la souris posée sur le texte de la marge demande l'infobulle de la
**colonne 0** de cette ligne. L'infobulle du commit n'est renvoyée que là, pour ne pas s'ouvrir à
chaque survol du code.

Limites :

- pas d'événement « la souris sort » : hors de l'éditeur, la surbrillance reste ;
- rien avant le délai de survol ;
- rien dans le vide après la fin d'une ligne : VS Code n'y demande pas d'infobulle, sauf tout près
  du dernier caractère ;
- la colonne 0 est aussi celle du premier caractère d'une ligne non indentée : l'infobulle y
  apparaît aussi.

## Double-clic sur un nom : fonctionne, sauf sur certaines lignes

Il n'y a pas non plus d'événement de clic. Le seul signal est `onDidChangeTextEditorSelection` avec
`kind === Mouse`, et VS Code ne l'envoie **que si la sélection change**.

- Un clic sur la marge place le curseur en colonne 0 (vérifié).
- Le deuxième clic d'un double-clic lance la commande interne `WordSelect` à cette position
  (`WordOperations.word`). En colonne 0, sans mot avant, elle sélectionne :
  - le mot qui commence en colonne 0 (`import os` → `import`) ;
  - ou l'indentation (`    return 0` → les 4 espaces) ;
  - ou **rien** si la ligne est vide ou commence par un séparateur de `editor.wordSeparators`
    (`#`, `@`, `(`, `)`, `}`, `"`…).
- Un double-clic sur un nom se reconnaît donc à ce couple : une sélection vide en colonne 0, puis
  exactement la sélection de `WordSelect` en colonne 0 sur la même ligne (`src/core/clickDetector.ts`).
  Le second clic suffit si le curseur y était déjà. La sélection du mot est ensuite annulée.
- **Angle mort, vérifié** : quand `WordSelect` ne sélectionne rien, le second clic ne change pas la
  sélection et VS Code n'envoie rien. L'API n'expose aucun autre événement de clic dans l'éditeur.
- Faux positif possible : double-cliquer exactement sur la moitié gauche du premier caractère d'une
  ligne de code non indentée.

**Repli retenu** (choisi par l'utilisateur) : garder le double-clic là où il marche, et ouvrir la
popup partout par le clic droit (**Show Commit Message**) ou par le lien de l'infobulle. Un clic
simple sur un nom surligne son commit.

## Menus

- `editor/context` : clic droit dans le code, y compris sur la marge. VS Code passe l'URI du
  document en argument.
- `editor/lineNumber/context` : clic droit sur les numéros de ligne. Menu **stable** en 1.148 (pas
  de `proposed` dans la table des points de menu). VS Code passe `{ lineNumber, uri }`
  (`lineNumber` à partir de 1), **plus un autre argument** : il ne faut pas le prendre pour une
  ligne.
- Le clic droit sur la marge place le curseur sur la ligne cliquée : **Show Commit Message** depuis
  `editor/context` prend la ligne du curseur.
- `when` sur deux clés posées par l'extension : `blameAnnotate.canAnnotate` (fichier suivi par git,
  pas encore annoté) et `blameAnnotate.active` (éditeur actif annoté).

## `Échap`

Un raccourci d'extension passe avant ceux de VS Code quand les deux conditions `when` sont vraies.
La condition exclut donc tout ce qu'Échap fait déjà : sélection, curseurs multiples, infobulle
(`editorHoverVisible`), recherche, autocomplétion, aide des paramètres, suggestion en ligne,
snippet, renommage, aperçu des références, éditeur intégré et **notifications**
(`notificationToastsVisible`).

## La popup

`vscode.window.showInformationMessage(titre, { modal: true, detail }, ...boutons)` :

- `detail` est du texte brut : ni Markdown, ni HTML, retours à la ligne gardés.
- Son aspect dépend du réglage `window.dialogStyle`, dont la valeur par défaut est **`native`** sur
  Windows (`"window.dialogStyle":{…default:"native"…}` dans `workbench.desktop.main.js`) :
  - `native` : boîte de Windows. Pas de défilement, texte non sélectionnable à la souris.
  - `custom` : boîte dessinée par VS Code. Sa feuille de style donne au détail
    `white-space:pre-wrap` et à son conteneur `overflow-y:auto; user-select:text`. Elle défile donc,
    et son texte se sélectionne.
- Une extension ne peut pas choisir le style. D'où les boutons **Copy Message** et **Copy Hash**, et
  le conseil du README.
- Sans bouton marqué `isCloseAffordance`, VS Code ajoute un bouton « Cancel ». La popup passe donc un
  bouton **Close** avec `isCloseAffordance: true` : il remplace « Cancel », et `Échap` le choisit.
- Pendant les tests d'extension, VS Code **refuse d'afficher les dialogues** (« DialogService:
  refused to show dialog in tests »). Les tests remplacent donc l'affichage (`CommitPopup.present`)
  et vérifient ce qui aurait été montré.

Autres pistes écartées : une webview ne s'ouvre que dans un onglet ou un panneau, pas en popup. Un
encadré « peek » sous la ligne (`editor.action.peekLocations` sur un document virtuel) défilerait et
se sélectionnerait, mais ce n'est pas une popup. Non retenu par l'utilisateur.

## Données git

- L'extension Git intégrée (`vscode.extensions.getExtension('vscode.git').exports.getAPI(1)`) donne
  le chemin de git (`git.path`) et le dépôt d'un fichier (`getRepository(uri)`, utile en multi-root
  et pour les dépôts imbriqués). Son `repository.state.onDidChange` signale les commits et checkouts.
  Si elle est désactivée, ou n'a pas ouvert ce dépôt : `git` du PATH et `git rev-parse
  --show-toplevel`.
- `git blame --line-porcelain -- <chemin relatif>` depuis la racine du dépôt. Avec des modifications
  non enregistrées : `--contents -` et le texte de l'éditeur sur l'entrée standard. Les lignes non
  commitées ont le hash `0000…0000`.
- Message : `git show -s --format=%B <hash>`, seulement à l'ouverture de la popup, gardé en cache par
  hash. Les retours à la ligne finaux, que git ajoute, sont retirés.
- Diff : la ligne `previous <hash> <chemin>` du blame donne le commit précédent et l'ancien nom du
  fichier. Les deux versions sont lues par `git show <hash>:<chemin>`.
- Toujours `child_process.spawn` avec un tableau d'arguments, sans shell, et un hash vérifié
  (`[0-9a-f]`) avant d'atteindre la ligne de commande.

## Tester l'interface sans toucher à la souris

VS Code accepte `--remote-debugging-port` : la fenêtre de test expose le protocole DevTools de
Chromium. `Input.dispatchMouseEvent` et `Input.dispatchKeyEvent` y envoient de vrais événements
(survol avec délai, double-clic avec `clickCount: 2`, clic droit), sans déplacer le pointeur de la
machine et sans que la fenêtre ait besoin d'être au premier plan. `Runtime.evaluate` lit ce qui est
dessiné, par exemple le texte de la marge avec `getComputedStyle(span, '::before').content`. Les menus
contextuels sont dans un shadow root. Une entrée de menu se choisit en la survolant puis avec
`Entrée` : un clic simulé la met en surbrillance sans la lancer.
