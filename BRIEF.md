# Extension VS Code : « Annotate with Git Blame » minimal, comme PyCharm

> Cahier des charges pour l'agent qui codera l'extension.
> Rédigé le 2026-12-01. Poste cible : Windows 10, VS Code 1.148.0.

## 1. Pourquoi

L'utilisateur vient de PyCharm et veut retrouver **une seule** fonction : « Annotate with Git Blame ».
Ce qui existe aujourd'hui ne convient pas :

- **Git intégré à VS Code** : le blame n'apparaît que dans la barre d'état (ligne courante) ou en fin de ligne,
  pas de marge, et pas de clic droit. L'infobulle interprète le message de commit comme du Markdown :
  retours à la ligne recollés, listes et `*`/`_` abîmés. Ce formatage n'est pas réglable.
- **GitLens (19.7.0)** : la marge existe, mais l'extension est jugée beaucoup trop chargée. Le message de commit est
  coincé dans une zone de 3 lignes avec barre de défilement, au milieu d'une boîte IA « Explain », de l'historique,
  d'une pub « Visual History PRO », d'un deuxième blame dans la barre d'état, de « Launchpad », de « Sign In »…

But : **une petite extension qui fait ça et rien d'autre.** Pas de compte, pas de réseau, pas de télémétrie,
pas d'IA, pas de vue latérale, pas de barre d'état.

## 2. Besoin exprimé par l'utilisateur

1. Clic droit → **« Annotate with Git Blame »**, comme dans PyCharm.
2. Les noms des auteurs s'affichent **dans une marge à gauche** du code. **Au survol** d'un nom, toutes les lignes
   **du même commit** sont mises en surbrillance.
3. Clic droit sur la marge → **« Disable Annotate »** (ou « Close Annotations ») pour la retirer.
4. **Double-clic** sur un nom dans la marge → une **popup** affiche le **message de commit bien formaté**.

## 3. Comportement détaillé

### 3.1 Activer

- Entrée **« Annotate with Git Blame »** dans le menu clic droit de l'éditor (`contributes.menus["editor/context"]`).
- Aussi au clic droit sur les numéros de ligne si le menu `editor/lineNumber/context` est disponible
  (c'est là qu'elle se trouve dans PyCharm). À vérifier sur VS Code 1.148.
- Visible seulement pour un fichier suivi par git (`when` sur une clé de contexte posée par l'extension).
  Quand l'annotation est déjà active, c'est l'entrée « Disable Annotate » qui s'affiche à la place.
- Aussi disponible dans la palette de commandes.

### 3.2 La marge

- Une colonne à gauche du code, **de largeur fixe et alignée**, pour chaque ligne : **nom de l'auteur**
  (tronqué avec « … » s'il est trop long) et **date courte** (`AAAA-MM-JJ`).
  Largeur et contenu réglables par un ou deux réglages simples.
- Les lignes consécutives du même commit forment un bloc. Afficher le nom seulement sur la première ligne du bloc
  est acceptable si c'est plus lisible (choix à proposer, pas imposé).
- Lignes **pas encore commitées** (modifiées dans l'éditeur ou dans la copie de travail) : texte neutre
  (« Not committed » ou vide), sans erreur.
- Couleurs du thème (`ThemeColor`), lisibles en thème clair et sombre.
- Technique attendue : décorations `before` (`DecorationRenderOptions.before`, `contentText` et `width`),
  comme les fait GitLens. L'API VS Code ne permet pas d'écrire du texte dans la vraie gouttière : `gutterIconPath`
  n'accepte que des images.

### 3.3 Survol : surbrillance du même commit

- Quand la souris passe sur le nom d'une ligne, **toutes les lignes du même commit** dans le fichier reçoivent
  un fond de surbrillance (décoration `isWholeLine`, couleur du thème).
- La surbrillance disparaît quand la souris survole une autre ligne, ou quand le curseur bouge.
- Une petite infobulle au survol est acceptable : hash court, auteur, date et première ligne du message,
  **en texte brut**.

### 3.4 Retirer

- Clic droit n'importe où dans l'éditeur annoté, y compris sur la marge → **« Disable Annotate »**.
- `Échap` retire aussi l'annotation (keybinding avec `when` sur la clé de contexte).
- L'annotation est propre à chaque éditeur : elle ne s'active pas dans les autres fichiers ouverts.

### 3.5 Double-clic : popup du commit

- La popup affiche, dans cet ordre : **hash court**, **auteur**, **date**, puis le **message complet**.
- Le message est affiché **tel qu'il a été écrit** : retours à la ligne respectés et **aucune interprétation Markdown**.
  Sert de référence : `git show -s --format=%B <hash>`.
- Si le message est long, il défile dans la popup. La popup ne le coupe pas à 3 lignes.
- Le texte peut être sélectionné et copié. Un bouton « Copier le hash » est le bienvenu.
- Bonus facultatif : un bouton « Voir le diff » de ce commit pour ce fichier.
- Pistes d'implémentation :
  - **boîte modale** `vscode.window.showInformationMessage(titre, { modal: true, detail: message }, ...boutons)`.
    C'est une vraie popup, le texte de `detail` n'est pas interprété comme du Markdown, et les retours à la ligne
    sont gardés. C'est le plus simple.
  - ou une **petite webview** si la modale rend mal (police, largeur).

## 4. Contraintes de l'API VS Code : à vérifier en premier (spike)

L'API ne donne **ni événement de survol, ni événement de double-clic** sur une décoration. Avant de construire le reste,
faire un petit prototype qui valide ces deux points et **dire honnêtement ce qui marche**.

| Besoin | Piste | Risque |
|---|---|---|
| Survol d'un nom → surbrillance | Un `HoverProvider` est appelé quand la souris s'arrête sur une position. S'en servir comme signal « la souris est sur la ligne N » pour poser la surbrillance, puis renvoyer l'infobulle ou rien. | Il ne se déclenche qu'après le délai de survol (`editor.hover.delay`, 300 ms par défaut). Il faut vérifier qu'il se déclenche bien quand la souris est **sur le texte injecté** de la marge. Il n'y a pas d'événement « la souris sort ». |
| Double-clic sur un nom | Écouter `onDidChangeTextEditorSelection` avec `kind === TextEditorSelectionChangeKind.Mouse`. Un clic sur la marge place le curseur en colonne 0. Un double-clic y produit une sélection qui commence en colonne 0. Les reconnaître avec un petit délai. | C'est une heuristique. Elle peut se confondre avec un double-clic sur le premier mot de la ligne. |
| Clic droit sur la marge | Menu `editor/context` avec `when` sur la clé de contexte. | Faible : le clic droit sur la marge ouvre le menu de l'éditeur. |

Si le double-clic ou le survol ne sont pas fiables, **le signaler à l'utilisateur avant d'aller plus loin**
et proposer le repli le plus proche :
- survol → surbrillance selon la ligne du **curseur** (clic simple sur un nom) ;
- double-clic → lien « Voir le message » dans l'infobulle (lien `command:` dans un `MarkdownString` avec `isTrusted`),
  ou raccourci clavier.

## 5. Données git

- Récupérer le chemin de git et le dépôt du fichier via l'API de l'extension Git intégrée
  (`vscode.extensions.getExtension('vscode.git').exports.getAPI(1)` : `git.path`, `getRepository(uri)`).
- Blame : `git blame --line-porcelain -- <fichier>`, lancé depuis la racine du dépôt.
  Si le document a des modifications non enregistrées, passer le contenu de l'éditeur avec `--contents -`
  (sur stdin) pour que les lignes restent alignées.
  Les lignes non commitées ont le hash `0000000000000000000000000000000000000000`.
- Message complet : seulement à l'ouverture de la popup, avec `git show -s --format=%B <hash>`.
  Le mettre en cache par hash.
- Recalculer après une modification ou un enregistrement (avec un délai d'attente) tant que l'annotation est active.
- Processus : `child_process.spawn` avec un tableau d'arguments, jamais une chaîne passée à un shell.
  Chemins Windows avec espaces.
- Fichier hors dépôt, non suivi, ou git absent : message clair, pas d'erreur brute.
- Fonctionne en workspace multi-root, où chaque dossier est un dépôt différent.

## 6. Hors périmètre

Pas de vue latérale, de barre d'état, de CodeLens, de blame en fin de ligne, d'historique, de graphe, de compte,
d'IA ni de fonctions payantes. L'extension ne doit dépendre ni de GitLens ni d'aucune autre extension que `vscode.git`.

## 7. Critères d'acceptation

Sur un fichier avec de l'historique, par exemple `C:\projets\mon-depot\src\app.py` :

1. Clic droit dans l'éditeur → « Annotate with Git Blame » → la marge apparaît. Pour chaque ligne, l'auteur et la date
   correspondent à `git blame` en ligne de commande.
2. Survol d'un nom → toutes les lignes de ce commit sont surlignées, et seulement celles-là.
3. Double-clic sur un nom → popup avec le message **identique** à `git show -s --format=%B <hash>`
   (mêmes retours à la ligne, aucun caractère transformé), hash, auteur et date.
4. Clic droit → « Disable Annotate », ou `Échap` → la marge disparaît, et le code revient à sa place.
5. Modifier une ligne → elle passe en « Not committed » sans casser l'alignement des autres.
6. Aucune requête réseau, aucun élément ajouté dans la barre d'état ni dans la barre latérale.
7. Si un point du §4 n'a pas pu être fait comme demandé, c'est **écrit dans le README** avec le repli choisi.
