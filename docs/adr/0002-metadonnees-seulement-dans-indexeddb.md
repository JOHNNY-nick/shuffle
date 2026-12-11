# ADR-0002 — Seules des métadonnées sont stockées dans IndexedDB

- Statut : accepté
- Date : 2026-12-11

## Contexte et problème

Pour reprendre une session (F-30 → F-33), il faut retrouver la playlist après rechargement. Stocker les vidéos elles-mêmes permettrait une reprise transparente.

## Options envisagées

1. Copier les vidéos dans IndexedDB / OPFS
2. Ne stocker que des métadonnées (nom, taille, date, durée, miniature, position) et réassocier les fichiers

## Décision

Option 2. Le contenu vidéo n'est jamais copié. La réassociation utilise les `FileSystemFileHandle` (Chromium) ou une re-sélection des fichiers, appariés par le triplet (nom, taille, date de modification).

## Conséquences

- ✅ Quota du navigateur préservé (quelques Ko par vidéo) ; pas de duplication de données personnelles volumineuses.
- ✅ « Effacer mes données » (F-34) est instantané et complet (`deleteDB`).
- ✅ Aucune base n'est créée tant que l'utilisateur n'a rien ajouté : une simple visite ne laisse pas de trace.
- ⚠️ Sous Firefox / Safari, l'utilisateur doit re-sélectionner ses fichiers après rechargement (bannière « Retrouver mes fichiers »).
- Toute donnée lue est revalidée par Zod (menace T2) : IndexedDB est modifiable par d'autres scripts de même origine.
