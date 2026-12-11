# ADR-0003 — `crypto.getRandomValues` et Fisher-Yates pour le shuffle

- Statut : accepté
- Date : 2026-12-11

## Contexte et problème

Les lecteurs grand public utilisent souvent un mélange biaisé (`sort(() => Math.random() - 0.5)`), ce qui fait réapparaître les mêmes vidéos.

## Décision

- Permutation **Fisher-Yates** (équiprobable).
- Entier uniforme par **rejet** : les tirages au-delà du plus grand multiple de `max` sont rejetés, ce qui supprime le biais de modulo.
- Source d'aléa : `crypto.getRandomValues`. `Math.random` est interdit dans tout le dépôt par une règle ESLint (`no-restricted-properties`).
- Répétition de playlist : nouvelle permutation par tour, sans que la première vidéo soit la dernière jouée ; l'échange correctif conserve l'uniformité.

## Conséquences

- ✅ Uniformité vérifiée par des tests du χ² (`tests/unit/shuffle.test.ts`) ; le même test échoue sur `sort()` aléatoire, contre-exemple pédagogique.
- ✅ Pas de répétition avant d'avoir tout joué (F-24), vérifié en unitaire et en E2E.
- ℹ️ Un PRNG non cryptographique suffirait fonctionnellement ; `crypto` est choisi pour la qualité garantie et l'absence de graine prévisible, à coût négligeable.
