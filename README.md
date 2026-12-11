# Shuffle

**Lecteur vidéo web 100 % local, avec une vraie lecture aléatoire.** Vos vidéos ne quittent jamais votre appareil.

Construit selon une démarche **DevSecOps** : CSP stricte + Trusted Types, validation de toutes les entrées, chaîne CI/CD avec SAST, SCA, DAST, SBOM, image signée et provenance SLSA.

<!-- Remplacer OWNER/REPO après création du dépôt -->
<!-- [![ci](https://github.com/OWNER/REPO/actions/workflows/ci.yml/badge.svg)](https://github.com/OWNER/REPO/actions/workflows/ci.yml) -->
<!-- [![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/OWNER/REPO/badge)](https://scorecard.dev/viewer/?uri=github.com/OWNER/REPO) -->

| Indicateur | Valeur |
|---|---|
| JavaScript livré | 43 Ko gzip (budget 80 Ko) |
| Lighthouse (mobile, 4G simulée) | 100 · 100 · 100 · 100 — LCP 0,8 s |
| Tests | 144 unitaires (100 % des lignes de `src/core`) · 31 scénarios E2E × 3 navigateurs |
| Dépendances de production | 2 (`zod`, `idb`) + polices auto-hébergées |
| Requêtes réseau sortantes | 0 |

---

## Fonctionnalités

- **Chargement** de fichiers, de dossiers entiers ou d'URL `https://`, par sélecteur ou glisser-déposer ; formats illisibles signalés avant l'ajout.
- **Shuffle non biaisé** : Fisher-Yates + `crypto.getRandomValues`, aucune répétition avant d'avoir tout vu, « précédent » qui remonte l'historique réel.
- **Modes** : répétition (aucune / une / toute la playlist), vitesse 0,5×–2×, image dans l'image, **mode cinéma** plein écran qui rend le tirage visible (historique, prochains tirages, diagnostic de sécurité).
- **Playlist** : miniatures générées localement, réordonnancement à la souris **et au clavier**, filtre insensible aux accents.
- **Reprise de session** : playlist, préférences et position de lecture mémorisées (métadonnées seulement), réassociation des fichiers au rechargement.
- **Vos données** : export/import JSON validé, effacement complet en un clic, panneau Diagnostic (CSP active, requêtes sortantes, Object URLs…).
- **Accessible** : WCAG 2.2 AA, tout au clavier (`?` affiche les raccourcis), thème clair/sombre.

## Démarrage

Prérequis : Node.js ≥ 22, FFmpeg (uniquement pour générer les vidéos de test E2E).

```bash
npm ci
npm run dev            # http://localhost:5173
```

| Script | Rôle |
|---|---|
| `npm run build` / `npm run preview` | Build de production / aperçu servi **avec les en-têtes de production** |
| `npm run lint` · `npm run typecheck` · `npm run format:check` | Qualité (ESLint sécurité, TypeScript strict, Prettier) |
| `npm test` · `npm test -- --coverage` | Tests unitaires Vitest (seuils de couverture bloquants) |
| `npm run fixtures` · `npm run test:e2e` | Vidéos de test (FFmpeg) · Playwright Chromium/Firefox/WebKit |
| `npm run size` | Budget de taille du bundle (après build) |

### Utilisation hors ligne (sans Docker)

```bash
npm run build
node scripts/serve.mjs dist 4180   # http://127.0.0.1:4180, en-têtes de sécurité appliqués
```

Serveur sans dépendance, limité à `127.0.0.1`, GET/HEAD uniquement, protégé contre la sortie du dossier servi.

### Conteneur

```bash
docker build -f deploy/Dockerfile -t shuffle .
docker run --read-only --tmpfs /tmp --cap-drop=ALL --security-opt=no-new-privileges \
  -p 8080:8080 shuffle
```

Nginx non-root (UID 101), images de base épinglées par digest, en-têtes de sécurité dans `deploy/security-headers.conf` — **source unique** reprise par `vite preview` (tests) et convertie en `dist/_headers` (Cloudflare Pages).

## Architecture

```
src/
├── core/        logique pure, 100 % testée : shuffle.ts (Fisher-Yates), queue.ts (file, historique, modes)
├── schemas/     Zod : frontière de confiance (IndexedDB, import JSON, URL)
├── services/    persistance IndexedDB, miniatures, Object URLs, fichiers, diagnostic
├── app/         Library : état applicatif, sans DOM
├── ui/          vues ; DOM construit uniquement via textContent (ui/dom.ts)
└── main.ts
```

Décisions détaillées : [docs/adr/](docs/adr/).

## Sécurité

| Pratique | Outil / mécanisme |
|---|---|
| Durcissement runtime | CSP stricte sans `unsafe-*`, Trusted Types `'none'`, `connect-src 'self'`, en-têtes HSTS/COOP/CORP/Permissions-Policy |
| Anti-XSS | Aucun `innerHTML` (ESLint `no-unsanitized` + Trusted Types), test E2E avec un fichier nommé `<img src=x onerror=alert(1)>.webm` |
| Validation | Schémas Zod stricts à chaque lecture d'IndexedDB et à l'import ; URL `https:` uniquement |
| Secrets | Gitleaks (pre-commit + CI) |
| SAST | Semgrep, CodeQL, ESLint security |
| SCA / licences | npm audit (+ signatures), OSV-Scanner, dependency-review, license-checker |
| IaC / conteneur | Hadolint, Trivy config, Trivy image, smoke test du conteneur durci |
| DAST | OWASP ZAP baseline (conteneur en CI + préproduction) |
| Supply chain | Actions épinglées par SHA, SBOM CycloneDX, Cosign keyless, provenance SLSA, Dependabot |
| Posture | OpenSSF Scorecard |

Documents : [threat model STRIDE](docs/03-threat-model.md) · [rapport de sécurité](docs/04-rapport-securite.md) · [politique de divulgation](SECURITY.md).

## Mise en place du dépôt GitHub

1. Créer le dépôt, pousser `main`, puis `pipx install pre-commit && pre-commit install`.
2. **Settings → Branches** : protéger `main` (PR obligatoire, checks verts, historique linéaire, commits signés).
3. **Settings → Code security** : secret scanning + push protection, Dependabot alerts, Private vulnerability reporting, CodeQL.
4. **Settings → Environments** : créer `production` avec approbation manuelle (utilisé par `release.yml`).
5. Remplacer `OWNER` dans `.github/CODEOWNERS` et décommenter les badges ci-dessus.
6. Optionnel : variable `PREPROD_URL` pour le DAST hebdomadaire (`zap.yml`).

Les releases sont produites par **release-please** à partir des [commits conventionnels](CONTRIBUTING.md) : la fusion de sa PR crée le tag `vX.Y.Z`, qui déclenche la publication de l'image signée.

## Dossier projet

| Document | Contenu |
|---|---|
| [01 — Cahier des charges](docs/01-cahier-des-charges.md) | Besoins, exigences, planning |
| [02 — Cahier technique](docs/02-cahier-technique.md) | Architecture, algorithmes, CSP, chaîne DevSecOps |
| [03 — Threat model](docs/03-threat-model.md) | STRIDE, état des mitigations |
| [04 — Rapport de sécurité](docs/04-rapport-securite.md) | Résultats des contrôles, constats, risques résiduels |
| [05 — Article](docs/05-article.md) | Retour d'expérience (portfolio) |
| [Design](design/README.md) | Directions visuelles A / B / C |

## Licence

[MIT](LICENSE). Polices sous licence SIL OFL 1.1 (DM Serif Display, Outfit, DM Mono, Syne).
