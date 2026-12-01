# Architecture de l'extension

## Principe

```
clic droit → Annotate with Git Blame
        │
        ▼
GitLocator (git + dépôt du fichier) ──► git blame --line-porcelain ──► parseLinePorcelain
        │                                                                   │
        ▼                                                                   ▼
AnnotationController : un commit par ligne ──► marginLabels ──► décorations `before` (la marge)
        ▲        │
        │        └── surbrillance (décoration isWholeLine) des lignes d'un commit
        │
  ├─ BlameHoverProvider : souris posée sur une ligne → surbrillance ; sur la marge → infobulle
  ├─ MarginClicks : changements de sélection → clic (surbrillance) ou double-clic (popup)
  └─ modifications du document → applyLineEdits tout de suite, git blame 600 ms plus tard
```

## Organisation du code

| Fichier | Rôle | Dépend de `vscode` ? |
| --- | --- | --- |
| `src/core/blame.ts` | lecture de `git blame --line-porcelain`, dates dans le fuseau de l'auteur | non |
| `src/core/marginText.ts` | texte de la marge, de largeur fixe | non |
| `src/core/lineEdits.ts` | déplace le commit de chaque ligne avec les modifications | non |
| `src/core/clickDetector.ts` | reconnaît clic et double-clic dans les changements de sélection | non |
| `src/git/gitProcess.ts` | lance git sans shell, erreurs typées | non |
| `src/git/gitCommands.ts` | blame, message, fichier à un commit, fichier suivi, racine du dépôt | non |
| `src/vscode/gitLocator.ts` | git et dépôt d'un fichier via l'extension Git intégrée, avec repli | oui |
| `src/vscode/annotationController.ts` | état de chaque document annoté, dessin de la marge et de la surbrillance, rafraîchissement | oui |
| `src/vscode/blameHover.ts` | survol d'une ligne : surbrillance ; infobulle sur la marge | oui |
| `src/vscode/marginClicks.ts` | clic et double-clic sur la marge | oui |
| `src/vscode/commitPopup.ts` | popup modale du commit, cache des messages | oui |
| `src/vscode/commitDiff.ts` | « View Diff » : documents `annotate-blame:` lus par `git show` | oui |
| `src/vscode/contextKeys.ts` | clés `blameAnnotate.canAnnotate` et `blameAnnotate.active` pour les menus et `Échap` | oui |
| `src/vscode/settings.ts` | lecture des réglages | oui |
| `src/extension.ts` | point d'entrée : crée les services et enregistre les commandes | oui |

## Choix

- **Une annotation par document**, pas par éditeur : VS Code recrée l'objet `TextEditor` quand on
  change d'onglet, et la marge doit revenir avec lui. La marge est redessinée à chaque
  `onDidChangeVisibleTextEditors`. Un même fichier ouvert deux fois côte à côte est annoté dans les
  deux éditeurs.
- **Édition** : la marge suit chaque frappe sans attendre git (`applyLineEdits` : les lignes
  touchées passent en « Not committed », les suivantes gardent leur commit). git est réinterrogé
  après 600 ms sans frappe, avec le texte de l'éditeur s'il n'est pas enregistré. Une réponse arrivée
  après une nouvelle modification est jetée.
- **Rafraîchissement** à l'enregistrement et à chaque changement d'état du dépôt signalé par
  l'extension Git (commit, checkout, stash).
- **Message de commit** lu seulement à l'ouverture de la popup, une fois par commit.

## Tests

- `test/unit/` (vitest, `npm run check`) : tout ce qui ne dépend pas de `vscode`. Les appels git
  sont testés contre un vrai dépôt temporaire, dans un dossier dont le chemin contient une espace.
  Ce dépôt est construit par `test/fixture/fixtureRepo.ts`, avec un historique connu : trois commits,
  deux auteurs, un message plein de caractères qui ressemblent à du Markdown.
- `test/integration/` (`npm run test:integration`) : le même dépôt, ouvert dans le VS Code installé
  avec un profil jetable, piloté à la souris et au clavier par le protocole DevTools (`cdp.ts`). Ce
  qui est vérifié est listé dans le README. Le résultat de chaque vérification et des captures de la
  fenêtre de test vont dans `.vscode-test/`.
