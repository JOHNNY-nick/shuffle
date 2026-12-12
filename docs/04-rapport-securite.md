# Rapport de sécurité — Shuffle v1.0.0

| | |
|---|---|
| **Date** | 11 décembre 2026 |
| **Périmètre** | Application (`src/`), chaîne d'approvisionnement (`package-lock.json`, `.github/`), déploiement (`deploy/`) |
| **Référentiels** | OWASP ASVS 4.0 niveau 1 (+ contrôles niveau 2 ciblés), OWASP Top 10 2021 |
| **Documents liés** | [Threat model](03-threat-model.md) · [ADR](adr/) · [Cahier technique](02-cahier-technique.md) |

---

## 1. Synthèse

Shuffle est une application 100 % statique : aucune donnée utilisateur ne quitte le navigateur. La surface d'attaque se limite aux **entrées locales** (fichiers, noms de fichiers, URL saisies, JSON importé, contenu d'IndexedDB) et à la **chaîne d'approvisionnement** (dépendances npm, actions GitHub, image de base).

- **Aucun finding High/Critical ouvert.**
- Un problème réel a été **détecté par les tests puis corrigé** pendant la réalisation (voir § 3.1 : Zod et `new Function`).
- Tous les contrôles de la CI GitHub sont **verts** (§ 2.2). Ils ont révélé quatre problèmes réels, corrigés (§ 3.6), dont une perte de sauvegarde sous Safari en navigation privée et des CVE critiques dans l'image de base.

## 2. Résultats des contrôles

### 2.1 Exécutés localement (11/12/2026)

| Contrôle | Outil | Résultat |
|---|---|---|
| Lint de sécurité | ESLint `strictTypeChecked` + `eslint-plugin-security` + `no-unsanitized` | **0 erreur, 0 avertissement** |
| Typage | TypeScript 5.9 `strict`, `noUncheckedIndexedAccess` | **0 erreur** |
| SAST | Semgrep 1.189 (`p/typescript`, `p/javascript`, `p/xss`, `p/secrets`, `p/github-actions`, `p/dockerfile`, `p/nginx`) | **0 finding** sur 68 fichiers |
| SCA | `npm audit` (toutes dépendances) | **0 vulnérabilité** |
| Licences | `license-checker --production` | MIT ×1, ISC ×1, OFL-1.1 ×4 (polices) — **conforme** à la liste d'autorisation |
| Tests unitaires | Vitest (144 tests) | **100 % verts** ; couverture lignes 87 % global, **100 % sur `src/core`** |
| Tests E2E | Playwright — 31 scénarios × Chromium, Firefox, WebKit, sous la CSP de production | **78 verts**, 15 ignorés (justifiés, § 4) |
| Accessibilité | axe-core (WCAG 2.2 AA) dans les E2E | **0 violation serious/critical** (vide, rempli, dialogue, thème clair) |
| Lighthouse | Profil mobile, 4G simulée | Performance **100**, Accessibilité **100**, Bonnes pratiques **100**, SEO **100** ; LCP **0,8 s** |
| Budget JS | `scripts/check-bundle-size.mjs` | **43,3 Ko gzip** (budget 80 Ko) |

### 2.2 Exécutés par la CI GitHub (run `38eb9ce`, 12/12/2026 — tous verts)

| Contrôle | Outil | Résultat |
|---|---|---|
| Secrets (historique complet) | Gitleaks | **0 fuite** |
| SAST | CodeQL `security-extended` (JS/TS + Actions), Semgrep | **0 alerte** |
| SCA | npm audit, `npm audit signatures`, OSV-Scanner | **0 vulnérabilité**, signatures valides |
| IaC | Hadolint (seuil warning), Trivy config | **0 finding** |
| Conteneur durci | Smoke test : `--read-only`, `--cap-drop=ALL`, UID 101, 7 en-têtes, `Server` sans version, POST → 403, `/.env` → 404, CSP sans `unsafe-*` ni joker | **OK** |
| Image | Trivy (HIGH/CRITICAL corrigeables) | **0** après corrections (§ 3.6) |
| DAST | OWASP ZAP baseline | **0 FAIL**, 65 PASS, 5 WARN (§ 3.7) |
| E2E | Playwright Linux : Chromium, Firefox, **WebKit (GStreamer)** | **verts** |
| Performance / a11y | Lighthouse CI | seuils atteints |
| Posture | OpenSSF Scorecard | publié (badge) |

Non encore exécutés : `release.yml` (SBOM, Cosign, SLSA), déclenché par le premier tag `v*` ; `zap.yml` sur une préproduction réelle.

## 3. Constats et corrections

### 3.1 Zod v4 tente un `eval` (corrigé — T15)
Les tests E2E échouent dès qu'une violation CSP apparaît en console. Ils ont révélé une violation `require-trusted-types-for` au chargement : **Zod v4 sonde `new Function(...)`** pour compiler ses validateurs à la volée. La CSP bloquait déjà l'appel (pas d'exécution possible), mais assouplir la CSP pour la performance de Zod aurait été une régression.
**Correction :** `z.config({ jitless: true })` dans `src/schemas/index.ts`. Plus aucune violation.

### 3.2 Erreur de configuration Nginx du starter kit (corrigé)
`limit_except GET HEAD { deny all; }` était placé dans `server {}` : Nginx refuse de démarrer. Déplacé dans chaque `location`.

### 3.3 Durcissement de la CSP par rapport au cahier technique
`img-src` sans `data:`, `worker-src 'none'`, `trusted-types 'none'`, ajout de `manifest-src`. `interest-cohort` (FLoC, abandonné) retiré de `Permissions-Policy` : il produisait une erreur console dans Chromium. Voir [ADR-0004](adr/0004-csp-stricte-trusted-types.md).

### 3.4 Pas de trace sans utilisation (amélioration vie privée)
La base IndexedDB n'est créée qu'au premier ajout : une simple visite ne laisse aucune donnée dans le navigateur (vérifié en E2E).

### 3.5 Règle ESLint désactivée (décision documentée)
`security/detect-object-injection` est désactivée : elle signale chaque `tableau[i]` typé, ce qui la rend inexploitable. Le risque (pollution de prototype via des clés contrôlées par l'attaquant) est couvert par : TypeScript strict + `noUncheckedIndexedAccess`, schémas Zod **stricts** (clé inconnue = rejet, testé avec `__proto__`), et aucune indexation par une clé externe non validée.

### 3.6 Problèmes révélés par la CI (corrigés)
| Constat | Cause | Correction |
|---|---|---|
| Le conteneur ne démarrait pas | `listen [::]:8080` alors que l'IPv6 est désactivé dans Docker ; puis `Permission denied` sur `/etc/nginx/snippets/` (dossier créé par `COPY --chmod=0644`, non traversable par l'UID 101) | Écoute IPv4 seule ; en-têtes copiés dans `/etc/nginx/` ; `docker logs` affiché en cas d'échec |
| **Safari / WebKit privé : rien n'était sauvegardé** | WebKit refuse les `Blob` dans IndexedDB en navigation privée : l'écriture des miniatures annulait toute la transaction ; de plus `indexedDB.databases()` n'y liste pas la base | Miniatures stockées en `ArrayBuffer` (reconverties puis revalidées à la lecture) ; marqueur `localStorage` d'existence de la base |
| Trivy : 4 CVE **critiques** nginx + CVE hautes (zlib, musl, OpenSSL, libxml2, expat, curl) | Image de base 1.30 épinglée, en retard sur les correctifs | Passage à `nginx-unprivileged:1.31-alpine` (digest) + `apk upgrade` au build (compromis reproductibilité / fraîcheur documenté) |

### 3.7 Avertissements ZAP acceptés
| Règle | Raison |
|---|---|
| 10055 CSP : directive joker | `media-src https:` nécessaire aux vidéos distantes (F-05). La règle étant en WARN, un contrôle **bloquant** du smoke test refuse tout `unsafe-*`, `*` ou `https:` hors `media-src`. |
| 90004 COEP absent | Volontaire : COEP gênerait la lecture de vidéos distantes ; COOP + CORP sont en place. |
| 10094 Base64, 10109 application moderne, 90005 Sec-Fetch-Dest | Informatifs (nom d'asset hashé, SPA, en-tête de requête et non de réponse). |

## 4. Tests ignorés (justification)

| Test | Navigateur | Raison |
|---|---|---|
| 8 tests qui décodent réellement la vidéo | WebKit **sous Windows** uniquement | Le portage WinCairo de Playwright ne décode pas la vidéo ; WebKit Linux (CI) les exécute |
| Plein écran | WebKit | Fullscreen API indisponible en WebKit headless |
| Glisser-déposer souris | WebKit | DnD HTML5 simulé non fiable ; la variante clavier est testée partout |
| Atteignabilité au Tab | WebKit | Les boutons ne sont pas tabulables par défaut (réglage système macOS) |
| Trusted Types / révocation d'Object URL par chargement d'image | Firefox, WebKit | Vérifiés sur Chromium ; la révocation est aussi couverte en unitaire |

## 5. Traçabilité des exigences « Must »

| Exigence | Vérification |
|---|---|
| F-01, F-20 | E2E « charge des vidéos, affiche durée et miniature » |
| F-02 | E2E « glisser-déposer de fichiers sur la fenêtre » |
| F-03 | E2E « format illisible » ; unitaire `media-types` |
| F-10, F-11, F-21 | E2E « lecture, passage automatique et fin de file » |
| F-12 | E2E « mode cinéma plein écran » |
| F-22, F-24 | Unitaire χ² (`shuffle.test.ts`), « aucune répétition » (`queue.test.ts`), E2E shuffle |
| F-23 | Unitaire « précédent » ; E2E shuffle + précédent |
| F-25 | Unitaire « cycle des modes », E2E « modes de répétition » |
| F-27 | E2E « retirer et vider » |
| F-30 | Unitaire « restaure playlist… », E2E « persistance » |
| F-34 | Unitaire « efface tout », E2E « effacer toutes les données locales » |
| F-41 | E2E « état vide », « fichier corrompu » |
| S-01 → S-08 | E2E `security.spec.ts`, unitaires `schemas`/`dom`/`services`, ESLint |
| S-20 → S-37 | Pipeline `ci.yml` / `release.yml` / `scorecard.yml` (§ 2.2) |

Les exigences S/C (F-04, F-05, F-13, F-14, F-15, F-26, F-28, F-31, F-32, F-33, F-35, F-40, F-42) sont implémentées ; toutes sauf F-04 (sélecteur de dossier natif) et F-15 (PiP, dépendant du navigateur) ont un test dédié.

## 6. Risques résiduels

| Risque | Niveau | Traitement |
|---|---|---|
| Extension de navigateur malveillante | Hors périmètre | Modèle de menace standard du web |
| Vulnérabilité d'un décodeur vidéo du navigateur | Faible | Dépend des mises à jour du navigateur |
| Métadonnées en clair dans IndexedDB (poste partagé) | Faible | Bouton d'effacement (F-34), aucune base sans usage |
| Vidéo distante : IP visible du serveur distant (T16) | Faible | Action explicite, HTTPS seul, pas de Referer |
| Protection de branche / commits signés (T14) | Moyen tant que non configuré | Checklist du README, Scorecard |
| Mozilla Observatory A+ (S-41) | À mesurer | Nécessite l'URL de production ; en-têtes déjà conformes |

## 7. Actions restantes (hors code)

1. ~~Créer le dépôt GitHub, pousser, vérifier que tous les jobs CI sont verts.~~ Fait : https://github.com/JOHNNY-nick/shuffle
2. Autoriser GitHub Actions à créer des pull requests (Settings → Actions → General), requis par release-please ; activer : protection de `main` (PR + checks + commits signés), secret scanning + push protection, Dependabot alerts, Private vulnerability reporting, environnement `production` avec approbation.
3. Remplacer `OWNER` dans `.github/CODEOWNERS`.
4. Déployer (Cloudflare Pages : `dist/_headers` est généré), définir la variable `PREPROD_URL`, mesurer Mozilla Observatory et securityheaders.com.
