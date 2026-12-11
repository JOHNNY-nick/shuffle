# Cahier technique — Shuffle

| | |
|---|---|
| **Version** | 1.1 — décembre 2026 (alignée sur l'implémentation) |
| **Documents liés** | `01-cahier-des-charges.md`, `03-threat-model.md`, `04-rapport-securite.md`, `adr/` |

---

## 1. Architecture générale

Shuffle est une **SPA statique** : tout s'exécute dans le navigateur. Le « serveur » ne fait que servir des fichiers statiques avec des en-têtes de sécurité.

```
┌──────────────────────────── Navigateur ────────────────────────────┐
│                                                                    │
│  ┌──────────┐   ┌────────────────┐   ┌──────────────────────────┐  │
│  │   UI     │──▶│  Store (état)  │──▶│  Services                │  │
│  │ (vues)   │◀──│  playlist,     │   │  • PlayerService         │  │
│  └──────────┘   │  queue, history│   │  • ShuffleService (F-Y)  │  │
│       │         └────────────────┘   │  • PersistenceService    │  │
│       ▼                 │            │  • ThumbnailService      │  │
│  <video> ◀── Object URL ◀── File     └──────────┬───────────────┘  │
│                                                 ▼                  │
│                                     IndexedDB (métadonnées)        │
└────────────────────────────────────────────────────────────────────┘
                 ▲  HTTPS + CSP stricte (fichiers statiques uniquement)
┌────────────────┴─────────────┐
│ Nginx non-root (conteneur)   │  ou  Cloudflare Pages / GitHub Pages
└──────────────────────────────┘
```

**Principe clé :** frontière de confiance unique = les entrées utilisateur (fichiers, noms de fichiers, URLs, JSON importé, contenu d'IndexedDB). Tout ce qui franchit cette frontière est validé.

---

## 2. Stack technique

| Couche | Choix | Justification |
|---|---|---|
| Langage | **TypeScript 5** (`strict`) | Typage = moins de bugs, meilleure lisibilité pour un relecteur |
| Build | **Vite** | Rapide, sortie statique, hash des assets (cache + SRI) |
| UI | **Vanilla TS + Web Components** (option : Lit ou Preact) | Bundle minuscule, surface d'attaque réduite, apprentissage des APIs natives |
| Style | CSS natif (custom properties, `@layer`) | Pas d'inline style → compatible CSP stricte |
| Validation | **Zod** | Schémas pour IndexedDB et import JSON |
| Stockage | **IndexedDB** via `idb` (wrapper ~1 Ko) | API promise, transactions |
| Drag & drop | API native + **SortableJS** (option) | Accessible au clavier à prévoir manuellement |
| Tests unitaires | **Vitest** + happy-dom | Rapide, compatible Vite |
| Tests E2E | **Playwright** | Multi-navigateurs, incl. WebKit (Safari) |
| Accessibilité | **axe-core** via `@axe-core/playwright` | Contrôle automatique en CI |
| Lint / format | ESLint (+ `eslint-plugin-security`, `eslint-plugin-no-unsanitized`) + Prettier | Règles de sécurité dès l'éditeur |
| Polices | DM Serif Display, Outfit, DM Mono **auto-hébergées** (`@fontsource`) | Supprime l'appel à Google Fonts (CSP + vie privée) |

### Arborescence du dépôt
```
shuffle/
├── .github/
│   ├── workflows/        ci.yml, release.yml, scorecard.yml, zap.yml
│   ├── dependabot.yml
│   └── CODEOWNERS
├── deploy/               Dockerfile, nginx.conf, security-headers.conf
├── docs/                 cahiers, threat model, ADR (décisions d'architecture)
├── src/
│   ├── core/             shuffle.ts, history.ts, queue.ts  ← logique pure, 100 % testée
│   ├── services/         player.ts, persistence.ts, thumbnails.ts
│   ├── ui/               composants
│   ├── schemas/          zod
│   └── main.ts
├── tests/  unit/  e2e/
├── .pre-commit-config.yaml
├── .gitleaks.toml
├── SECURITY.md
└── package.json / package-lock.json
```

---

## 3. Modèle de données

```ts
// Métadonnées persistées — JAMAIS le contenu binaire
interface VideoEntry {
  id: string;              // crypto.randomUUID()
  name: string;            // nom de fichier, traité comme donnée non fiable
  size: number;            // octets — sert à réassocier le fichier
  lastModified: number;    // idem
  type: string;            // MIME déclaré
  duration?: number;       // secondes
  thumbnail?: Blob;        // JPEG ~10 Ko généré localement
  resumeAt?: number;       // position de reprise (s)
  source: 'file' | 'url';
  url?: string;            // uniquement si source === 'url', https: obligatoire
}

interface PlayerState {
  order: string[];         // ordre manuel (ids)
  queue: string[];         // ordre de lecture courant (permuté si shuffle)
  history: string[];       // pile des ids réellement joués
  cursor: number;          // position dans queue
  shuffle: boolean;
  repeat: 'off' | 'one' | 'all';
  volume: number;          // 0..1
  muted: boolean;
}
```

**Stores IndexedDB** (base `shuffle`, version 1 — créée seulement au premier ajout) :
| Store | Clé | Contenu |
|---|---|---|
| `videos` | `id` | `VideoEntry` |
| `state` | `'player'`, `'prefs'` | `PlayerState`, préférences (thème, vitesse) |
| `handles` | `id` | `FileSystemFileHandle` (Chromium uniquement) |

Chaque lecture passe par `VideoEntrySchema.safeParse()` ; une entrée invalide est ignorée et journalisée en console (jamais exécutée ni rendue telle quelle).

---

## 4. Algorithmes clés

### 4.1 Shuffle Fisher-Yates avec aléa cryptographique
```ts
// Entier uniforme dans [0, max) sans biais de modulo
function randomInt(max: number): number {
  const limit = Math.floor(0x1_0000_0000 / max) * max;
  const buf = new Uint32Array(1);
  let x: number;
  do { crypto.getRandomValues(buf); x = buf[0]; } while (x >= limit);
  return x % max;
}

export function fisherYates<T>(input: readonly T[]): T[] {
  const a = [...input];
  for (let i = a.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
```
**Test statistique (Vitest)** : sur 3 éléments, 60 000 tirages → chaque permutation apparaît ~10 000 fois ; test du χ² avec seuil p > 0,001. Le même test sur `sort(() => Math.random() - 0.5)` échoue — bon exemple pédagogique pour le README.

### 4.2 File d'attente et historique
- Activation du shuffle : `queue = [courant, ...fisherYates(reste)]` → la vidéo en cours ne saute pas.
- **Suivant** : `cursor++` ; en fin de file → si `repeat === 'all'`, nouvelle permutation en évitant que la 1re vidéo soit la dernière jouée ; sinon arrêt.
- **Précédent** : si position > 3 s → retour au début ; sinon `history.pop()`.
- `repeat === 'one'` : `video.loop = true`, aucun changement de file.
- Désactivation du shuffle : `queue = order`, `cursor = order.indexOf(courant)`.

### 4.3 Réassociation des fichiers après rechargement
Les Object URLs meurent avec l'onglet. Stratégie :
1. **Chromium** : stockage des `FileSystemFileHandle` → `handle.queryPermission()` puis `requestPermission()` sur geste utilisateur.
2. **Firefox / Safari** : l'utilisateur re-sélectionne le dossier ; association par le triplet `(name, size, lastModified)`.

### 4.4 Miniatures
`video.currentTime = min(10 % durée, 5 s)` → événement `seeked` → `canvas.drawImage` → `canvas.toBlob('image/jpeg', 0.7)` sur un canvas 320×180. Le tout dans un élément `<video>` hors écran, URL révoquée ensuite.

---

## 5. Sécurité applicative

### 5.1 Content Security Policy (production)
```
default-src 'self';
script-src 'self';
style-src 'self';
img-src 'self' blob:;
media-src 'self' blob: https:;
font-src 'self';
connect-src 'self';
worker-src 'none';
manifest-src 'self';
object-src 'none';
base-uri 'none';
form-action 'none';
frame-ancestors 'none';
upgrade-insecure-requests;
require-trusted-types-for 'script';
trusted-types 'none'
```
- `media-src blob:` est **indispensable** pour lire les Object URLs.
- `media-src https:` car F-05 (URLs distantes) est implémenté ; le retirer si la fonctionnalité est abandonnée.
- Par rapport à la v1.0 de ce document : `data:` retiré de `img-src`, `worker-src 'none'`, `trusted-types 'none'` (aucune politique nécessaire) — voir ADR-0004.
- Zod est configuré en mode `jitless` : sinon il tente `new Function` (bloqué par la CSP, mais source de violations).
- Phase de rodage possible : `Content-Security-Policy-Report-Only`.

### 5.2 Défense XSS
- Règle ESLint `no-unsanitized/property` : interdit `innerHTML`, `outerHTML`, `insertAdjacentHTML`.
- Tous les noms de fichiers rendus via `textContent`.
- Trusted Types imposés par la CSP → toute affectation `innerHTML` restante lève une exception.
- **Test de non-régression** : fixture de fichier nommé `<img src=x onerror=alert(1)>.mp4`, le test E2E vérifie qu'aucun `alert` n'est déclenché et que le nom s'affiche littéralement.

### 5.3 URLs distantes (F-05)
```ts
const RemoteUrl = z.string().url().refine(u => new URL(u).protocol === 'https:', 'HTTPS uniquement');
```

### 5.4 En-têtes HTTP
Voir `deploy/security-headers.conf` (source unique, également servie par `vite preview` et convertie en `dist/_headers`) : HSTS 2 ans + preload, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Permissions-Policy` (caméra, micro, géoloc… désactivés ; `fullscreen=(self)`, `picture-in-picture=(self)`), `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Resource-Policy: same-origin`.

---

## 6. Chaîne DevSecOps

### 6.1 Vue d'ensemble — « shift left »
```
 Poste dev            Pull Request                       main / release                 Run
 ─────────            ────────────                       ──────────────                 ───
 pre-commit   ──▶  lint · typecheck · tests   ──▶  build image · Trivy image  ──▶  DAST ZAP (préprod)
 • gitleaks        Gitleaks (historique)            SBOM CycloneDX                  Observatory / headers
 • eslint-sec      Semgrep · CodeQL (SAST)          Cosign sign (keyless OIDC)      Scorecard hebdo
 • prettier        npm audit · OSV-Scanner (SCA)    Attestation SLSA provenance     Dependabot continu
                   Licences · Hadolint · Trivy cfg  Déploiement
                   Lighthouse CI · axe
```

### 6.2 Outils et rôle de chacun
| Catégorie | Outil | Moment | Bloquant ? |
|---|---|---|---|
| Secrets | **Gitleaks** | pre-commit + CI | Oui |
| SAST | **Semgrep** (règles `p/typescript`, `p/xss`, `p/secrets`) | PR | Oui (ERROR) |
| SAST | **CodeQL** (`javascript-typescript`) | PR + hebdo | Oui (High+) |
| SCA | **npm audit** `--audit-level=high` + **OSV-Scanner** | PR | Oui |
| Licences | `license-checker` (liste d'autorisation MIT/ISC/Apache-2.0/BSD) | PR | Oui |
| IaC / Dockerfile | **Hadolint** + **Trivy config** | PR | Oui |
| Image | **Trivy image** (`--severity HIGH,CRITICAL --ignore-unfixed`) | main | Oui |
| SBOM | **Syft** / `@cyclonedx/cyclonedx-npm` | release | — |
| Signature | **Cosign** keyless (OIDC GitHub) | release | — |
| Provenance | `actions/attest-build-provenance` (SLSA) | release | — |
| DAST | **OWASP ZAP baseline** | après déploiement préprod | Oui (WARN configurables) |
| Posture | **OpenSSF Scorecard** | hebdo | Non (suivi) |
| Qualité | Lighthouse CI, axe-core | PR | Oui (seuils § 4 CdC) |
| Dépendances | **Dependabot** (npm, actions, docker) | continu | — |

Les résultats SAST/SCA sont publiés au format **SARIF** dans l'onglet *Security → Code scanning* de GitHub : un tableau de bord gratuit et centralisé.

### 6.3 Durcissement du pipeline lui-même
- `permissions: contents: read` au niveau du workflow ; élévation job par job (`security-events: write`, `id-token: write`, `packages: write`).
- Actions tierces **épinglées par SHA** (Dependabot les met à jour). Les SHA sont renseignés dans tous les workflows (commentaire `# vX.Y.Z` pour la lisibilité).
- `step-security/harden-runner` en mode `audit` puis `block` (liste blanche des domaines sortants).
- Jamais de `pull_request_target` avec checkout du code de la PR.
- Secrets : aucun nécessaire grâce à OIDC (Cosign, GHCR via `GITHUB_TOKEN`).
- Environnement `production` protégé avec approbation manuelle.

### 6.4 Gestion des vulnérabilités
| Sévérité | Délai de correction |
|---|---|
| Critical | 48 h |
| High | 7 jours |
| Medium | 30 jours |
| Low | Best effort |

Toute exception est tracée dans `.trivyignore` / `.semgrepignore` / `.gitleaksignore` **avec un commentaire, une date d'expiration et un lien vers une issue**.

### 6.5 Conteneur
- Build multi-stage : `node:22-alpine` (build) → `nginxinc/nginx-unprivileged:alpine` (run).
- Utilisateur non-root (UID 101), port 8080.
- Exécution recommandée : `--read-only --cap-drop=ALL --security-opt=no-new-privileges --tmpfs /tmp`.
- Images de base épinglées par digest.
- `HEALTHCHECK` intégré.

### 6.6 Branches et revue
- Trunk-based : branches courtes `feat/*`, `fix/*`, PR vers `main`.
- Règles : 1 revue (auto-revue acceptée en solo mais PR obligatoire), checks verts, historique linéaire, commits signés (SSH ou Gitsign).
- Commits conventionnels → `release-please` génère version + changelog.

---

## 7. Stratégie de test

| Niveau | Outil | Cible |
|---|---|---|
| Unitaire | Vitest | `src/core/**` ≥ 90 %, global ≥ 80 % |
| Statistique | Vitest | Uniformité Fisher-Yates (χ²) |
| Composant | Vitest + happy-dom | Contrôles, playlist |
| E2E | Playwright (Chromium, Firefox, WebKit) | Parcours : charger → lire → shuffle → précédent → recharger → reprise |
| Sécurité | Playwright | Nom de fichier XSS, URL `javascript:`, JSON importé malformé, CSP violée = échec |
| Accessibilité | axe-core | 0 violation *serious/critical* |
| Performance | Lighthouse CI | ≥ 90 |

Vidéos de test : clips de 2 s générés par FFmpeg dans la CI (`ffmpeg -f lavfi -i testsrc=d=2 …`) — aucun binaire lourd dans le dépôt.

---

## 8. Environnements et déploiement

| Env. | Déclencheur | Hébergement | Contrôles |
|---|---|---|---|
| Local | `npm run dev` | Vite | pre-commit |
| Préprod (preview) | chaque PR | Cloudflare Pages preview ou conteneur Fly.io | ZAP baseline |
| Production | tag `v*` | Cloudflare Pages / GitHub Pages **ou** conteneur signé | Approbation manuelle, vérif. signature Cosign |

> Sur Cloudflare / GitHub Pages, les en-têtes se configurent via `_headers` (Cloudflare) — GitHub Pages ne permet pas de CSP par en-tête, d'où l'intérêt pédagogique de la variante conteneur Nginx.

---

## 9. Observabilité (respectueuse de la vie privée)
- Aucune analytics tierce.
- `report-to` CSP vers un endpoint optionnel (ex. worker Cloudflare) **sans** donnée utilisateur → détecter les violations en production.
- Journal d'erreurs local, visible dans un panneau « Diagnostic » de l'app.

---

## 10. Décisions d'architecture (ADR) à rédiger
1. ADR-001 — Vanilla TS plutôt qu'un framework
2. ADR-002 — Métadonnées seulement dans IndexedDB, pas de binaire
3. ADR-003 — `crypto.getRandomValues` pour le shuffle
4. ADR-004 — CSP stricte + Trusted Types
5. ADR-005 — Signature keyless Cosign plutôt que clé gérée

Format recommandé : MADR (`docs/adr/NNNN-titre.md`).
