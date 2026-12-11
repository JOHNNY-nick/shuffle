# Contribuer

## Mise en place
```bash
npm ci
pipx install pre-commit && pre-commit install   # Gitleaks, hadolint, ESLint, Prettier avant chaque commit
npm run fixtures                                 # vidéos de test (FFmpeg)
```

## Flux de travail
- Branches courtes depuis `main` (`feat/…`, `fix/…`), fusion par PR uniquement, checks verts obligatoires.
- **Commits conventionnels** (`feat:`, `fix:`, `docs:`, `chore:`, `ci:`, `build:`, `test:`, `refactor:`) : release-please en déduit la version et le CHANGELOG.
- Commits signés (SSH ou Gitsign).

## Règles de sécurité du code
- Construire le DOM avec `src/ui/dom.ts` (`h()`, `setText()`) : jamais `innerHTML`, `insertAdjacentHTML`, `DOMParser`… (bloqués par ESLint et par Trusted Types).
- Aucun style ni script inline : la CSP les refuse. Valeurs dynamiques → custom properties CSS via `style.setProperty`.
- Toute donnée externe (fichier, URL, JSON, IndexedDB) passe par un schéma Zod de `src/schemas/`.
- Aléa : `randomInt()` de `src/core/shuffle.ts` ; `Math.random` est interdit.
- Toute Object URL passe par `ObjectUrlRegistry` (révocation garantie).
- Nouvelle dépendance : la justifier dans la PR (taille, licence, maintenance, alternative native).

## Vérifications locales
```bash
npm run format:check && npm run lint && npm run typecheck
npm test -- --coverage
npm run build && npm run size
npm run test:e2e
```
