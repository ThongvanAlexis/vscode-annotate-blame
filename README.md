# Annotate with Git Blame pour VS Code

Le « Annotate with Git Blame » de PyCharm dans VS Code, et rien d'autre : les auteurs et les dates
dans une marge à gauche du code, la surbrillance des lignes d'un même commit au survol, et le
message de commit dans une popup.

Pas de compte, pas de réseau, pas de télémétrie, pas d'IA, pas de vue latérale ni de barre d'état.
La seule dépendance est l'extension Git intégrée à VS Code (`vscode.git`), et l'extension fonctionne
même sans elle.

## Installer

Prérequis : VS Code 1.109 ou plus récent, Git, Node.js et la commande `code` dans le PATH (VS Code
l'installe par défaut sous Windows).

```powershell
cd vscode-blame-annotate
npm install            # une seule fois : récupère les outils de compilation
npm run install-local  # vérifie, compile, crée blame-annotate.vsix et l'installe dans VS Code
```

Ensuite, dans VS Code : `Ctrl+Shift+P` puis **Developer: Reload Window**, ou fermer et rouvrir VS Code.

Sans ligne de commande : vue **Extensions** (`Ctrl+Shift+X`), menu `…` en haut, **Install from
VSIX…**, puis choisir `blame-annotate.vsix` (créé par `npm run package`).

- **Mettre à jour** après une modification du code : relancer `npm run install-local`.
- **Désinstaller** : `code --uninstall-extension local.blame-annotate`, ou bouton *Uninstall* dans
  la vue Extensions.

## Utiliser

| Action | Effet |
| --- | --- |
| Clic droit dans le code ou sur les numéros de ligne → **Annotate with Git Blame** | affiche la marge (fichier suivi par git seulement) |
| Souris posée sur une ligne, code ou marge | surligne toutes les lignes du commit de cette ligne |
| Souris posée sur un nom de la marge | en plus, infobulle : hash court, auteur, date, première ligne du message |
| Clic sur un nom | surligne aussi les lignes de ce commit |
| **Double-clic sur un nom** | popup du commit : hash court, auteur, date, puis le message complet tel qu'il a été écrit |
| Clic droit → **Show Commit Message** | la même popup, pour la ligne cliquée (marche sur toutes les lignes) |
| Lien **Show commit message** de l'infobulle | la même popup |
| Clic droit → **Disable Annotate**, ou `Échap` | retire la marge, le code revient à sa place |

Les trois commandes existent aussi dans la palette (`Ctrl+Shift+P`, « Git Blame »).

- **La marge** : nom de l'auteur (coupé avec « … » s'il est trop long) et date courte `AAAA-MM-JJ`,
  dans la couleur des numéros de ligne du thème. Elle a une largeur fixe : le code reste aligné.
- **Lignes non commitées** (modifiées dans l'éditeur ou sur le disque) : « Not committed », en plus
  pâle. Une ligne tapée passe tout de suite en « Not committed » ; git est réinterrogé 0,6 s après la
  dernière frappe, à l'enregistrement et après un commit ou un checkout.
- **La popup** a quatre boutons : **Copy Hash** (hash complet), **Copy Message**, **View Diff** (ce
  que ce commit a changé dans ce fichier) et **Close** (`Échap` ferme aussi).
- **Propre à chaque fichier** : annoter un fichier n'annote pas les autres. Le même fichier ouvert
  dans deux éditeurs côte à côte est annoté dans les deux.
- **Échap** sert d'abord à ce qu'il fait déjà dans VS Code : fermer une infobulle, une notification,
  la recherche, l'autocomplétion, ou annuler une sélection. Il retire la marge quand il n'a rien
  d'autre à faire.

### Réglages

`Ctrl+,` puis chercher « Annotate with Git Blame ».

| Réglage | Défaut | Rôle |
| --- | --- | --- |
| `blameAnnotate.width` | `26` | largeur de la marge en caractères, auteur et date compris (4 à 80) |
| `blameAnnotate.showDate` | `true` | afficher la date après l'auteur |
| `blameAnnotate.labelEveryLine` | `true` | nom sur chaque ligne ; `false` : seulement sur la première ligne de chaque bloc du même commit |
| `blameAnnotate.hoverTooltip` | `true` | infobulle au survol de la marge (la surbrillance reste sans elle) |

Les couleurs se changent dans `workbench.colorCustomizations` : `blameAnnotate.marginForeground`,
`blameAnnotate.uncommittedForeground`, `blameAnnotate.marginBackground`,
`blameAnnotate.highlightBackground`, `blameAnnotate.highlightOverviewRuler`.

## Limites et replis choisis

VS Code ne donne aux extensions **ni événement de survol, ni événement de double-clic** sur une
décoration. Les deux ont été vérifiés dans un vrai VS Code 1.148 avant le reste (détails dans
`docs/01-vscode-api.md`).

- **Survol : fait, sur le code comme sur la marge.** Il passe par le mécanisme des infobulles, donc
  il ne réagit qu'après le délai `editor.hover.delay` (300 ms par défaut), et seulement quand la
  souris s'arrête sur du texte. Il n'existe pas d'événement « la souris sort » : dans le vide après
  la fin d'une ligne, ou hors de l'éditeur, la surbrillance reste sur la dernière ligne survolée.
  Elle s'efface quand le curseur bouge. L'infobulle apparaît aussi sur le premier caractère d'une
  ligne de code non indentée, que VS Code ne distingue pas de la marge.
- **Double-clic : fait, sauf sur deux sortes de lignes.** Il ne marche pas sur les **lignes vides**
  ni sur les lignes qui **commencent par un signe** (`#`, `@`, `)`, `}`, `"""`…). VS Code ne signale
  alors rien à l'extension. **Repli retenu** : sur toutes les lignes, clic droit → **Show Commit
  Message**, ou le lien **Show commit message** de l'infobulle.
- **Popup : boîte modale de VS Code.** Le message s'affiche en texte brut, retours à la ligne
  respectés, sans interprétation Markdown. Son aspect dépend d'un réglage de VS Code qu'une extension
  ne peut pas choisir :
  - par défaut sous Windows (`window.dialogStyle: native`), c'est une boîte de Windows : elle ne
    défile pas, et son texte ne se sélectionne pas à la souris. Les boutons **Copy Message** et
    **Copy Hash** sont là pour ça ;
  - avec `"window.dialogStyle": "custom"` dans les réglages de VS Code, la boîte prend l'aspect de
    VS Code et les couleurs du thème, défile, et son texte se sélectionne. Ce réglage change tous les
    dialogues de VS Code.

## Développer

```powershell
npm run check             # vérification des types + tests unitaires (vitest)
npm run test:integration  # lance une instance séparée de VS Code et la pilote à la souris
npm run watch             # recompile à chaque modification
```

`F5` dans VS Code ouvre une seconde fenêtre avec l'extension chargée depuis les sources.

`npm run test:integration` construit un petit dépôt git de test dans `.vscode-test\fixture repo\`,
ouvre le VS Code installé dessus avec un profil jetable, puis envoie de vrais événements souris et
clavier à cette fenêtre seulement (protocole DevTools : le pointeur de la machine ne bouge pas).
Pour comparer en plus chaque ligne d'un fichier réel avec `git blame` :

```powershell
$env:BLAME_ANNOTATE_CHECK_FILE = 'C:\projets\mon-depot\src\app.py'
npm run test:integration
```

## Documentation

- `BRIEF.md` : le cahier des charges
- `docs/01-vscode-api.md` : ce que VS Code permet, le résultat du spike et les contournements
- `docs/02-architecture.md` : organisation du code
