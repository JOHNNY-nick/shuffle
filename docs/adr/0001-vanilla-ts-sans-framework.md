# ADR-0001 — TypeScript natif plutôt qu'un framework UI

- Statut : accepté
- Date : 2026-12-11

## Contexte et problème

L'interface comporte un lecteur, une playlist et quelques dialogues. Le cahier des charges impose un bundle JS < 80 Ko gzip (NF-02), une surface d'attaque minimale et une CSP stricte sans `unsafe-inline`.

## Options envisagées

1. React / Vue / Svelte
2. Lit ou Preact (Web Components légers)
3. TypeScript natif + API DOM, avec un petit utilitaire de construction (`src/ui/dom.ts`)

## Décision

Option 3. Le DOM est construit exclusivement via `h()` / `textContent` ; le HTML statique de la page sert de squelette (rendu immédiat, LCP 0,8 s).

## Conséquences

- ✅ Bundle de 43 Ko gzip, dont l'essentiel est Zod ; aucune dépendance UI à auditer.
- ✅ Aucune API de rendu HTML (`innerHTML`, `dangerouslySetInnerHTML`, `v-html`) n'existe dans le code : la règle ESLint `no-unsanitized` et Trusted Types le garantissent.
- ✅ Apprentissage direct des API natives (`<video>`, File API, IndexedDB, Fullscreen), objectif pédagogique du projet.
- ⚠️ Réconciliation de la playlist écrite à la main (`PlaylistView.render`, par clé) ; à reconsidérer si l'UI grossit beaucoup.
