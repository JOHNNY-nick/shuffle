# Threat model — Shuffle (STRIDE)

Version 1.1 — mise à jour en fin de phase 04 (implémentation complète). À tenir à jour à chaque évolution de la surface d'attaque.

## 1. Actifs
| Actif | Sensibilité |
|---|---|
| Fichiers vidéo de l'utilisateur | Élevée (vie privée) — ne quittent jamais le navigateur |
| Métadonnées (noms de fichiers, historique de lecture) | Moyenne — révèlent des habitudes |
| Intégrité du code servi | Élevée — un JS compromis lit tous les fichiers chargés |
| Pipeline CI/CD et compte GitHub | Élevée — point d'entrée d'une attaque supply chain |

## 2. Frontières de confiance
1. Utilisateur → application (fichiers, noms, URLs, JSON importé)
2. Application → IndexedDB (stockage modifiable par toute extension ou script même origine)
3. Serveur / CDN → navigateur (code servi)
4. Registre npm / GitHub Actions → pipeline (dépendances)
5. Développeur → dépôt (commits)

## 3. Menaces STRIDE
| # | Cat. | Menace | Scénario | Mitigation | Exigence |
|---|---|---|---|---|---|
| T1 | **T**ampering | XSS via nom de fichier | Un fichier nommé `<img src=x onerror=…>.mp4` est rendu via `innerHTML` | `textContent`, ESLint `no-unsanitized`, Trusted Types, CSP | S-01, S-03 |
| T2 | **T**ampering | IndexedDB empoisonnée | Données malformées injectées (extension, devtools) provoquent un crash ou une injection | Validation Zod à la lecture | S-04 |
| T3 | **T**ampering | Import JSON malveillant | Playlist importée avec URLs `javascript:` ou champs géants | Schéma Zod, limite de taille, `https:` only | S-04, S-05 |
| T4 | **T**ampering | Dépendance npm compromise | Paquet typosquatté ou mainteneur compromis exfiltre des données | Lockfile, `npm ci`, SCA, peu de dépendances, CSP `connect-src 'self'` bloque l'exfiltration | S-20 → S-22, S-01 |
| T5 | **T**ampering | Action GitHub compromise | Tag d'action déplacé vers un code malveillant | Épinglage par SHA, harden-runner, permissions minimales | S-25, S-35 |
| T6 | **S**poofing | Image conteneur substituée | Image non officielle déployée | Signature Cosign + vérification avant déploiement | S-24 |
| T7 | **I**nformation disclosure | Fuite de secrets | Token commité dans le dépôt | Gitleaks pre-commit + CI, push protection GitHub | S-30 |
| T8 | **I**nformation disclosure | Fuite via Referer / tiers | Polices Google Fonts révèlent l'IP et l'usage | Polices auto-hébergées, `Referrer-Policy: no-referrer` | S-08, S-02 |
| T9 | **I**nformation disclosure | Historique visible sur poste partagé | Une autre personne voit ce qui a été regardé | Bouton « Effacer mes données » | F-34 |
| T10 | **D**enial of service | Playlist énorme / fichier corrompu | Gel de l'onglet | Virtualisation de liste, timeouts sur génération de miniature, gestion `error` du `<video>` | NF-03, F-41 |
| T11 | **D**enial of service | Fuite mémoire Object URL | Des centaines d'URL non révoquées | `revokeObjectURL` systématique | S-06 |
| T12 | **E**levation of privilege | Clickjacking | L'app est intégrée dans une iframe piégée | `frame-ancestors 'none'` | S-01 |
| T13 | **E**levation of privilege | Évasion du conteneur | Exploit Nginx → root | Non-root, read-only, `cap-drop ALL`, image minimale scannée | S-40, S-33 |
| T14 | **R**epudiation | Commit non attribuable | Code malveillant poussé sous une autre identité | Commits signés, protection de branche | S-34 |
| T15 | **T**ampering | Dépendance qui recourt à `eval` | Une bibliothèque compile du code à l'exécution (`new Function`) ; si la CSP était assouplie pour elle, elle ouvrirait une voie d'injection | CSP sans `unsafe-eval` ; Zod en mode `jitless` ; violation CSP = échec des tests E2E | S-01 |
| T16 | **I**nformation disclosure | Vidéo distante (F-05) | Le serveur distant voit l'IP et l'heure de lecture | Action explicite de l'utilisateur, HTTPS seul, `Referrer-Policy: no-referrer`, aucune donnée envoyée par Shuffle | S-05, S-02 |
| T17 | **D**enial of service | Import JSON géant | Fichier de plusieurs centaines de Mo qui gèle l'onglet au parsing | Taille vérifiée (1 Mo) **avant** lecture et parsing ; 5 000 entrées max | S-04 |

## 4. État des mitigations (v1.1)
| Menace | Implémentation | Vérification automatisée |
|---|---|---|
| T1 | `src/ui/dom.ts` (`textContent` uniquement, attributs `on*`/`style` refusés), Trusted Types `'none'` | `tests/unit/dom.test.ts`, E2E « XSS par nom de fichier », « Trusted Types », ESLint `no-unsanitized` |
| T2 | `src/services/persistence.ts` : `safeParse` à chaque lecture, `reconcile()` de l'état | `tests/unit/library.test.ts` (enregistrements empoisonnés), E2E « IndexedDB empoisonnée » |
| T3, T17 | `parsePlaylistImport()` : taille, JSON, schéma strict, URL https, ids uniques | `tests/unit/schemas.test.ts`, E2E « import JSON malveillant » |
| T4 | Lockfile, `npm ci --ignore-scripts`, 2 dépendances de production, `connect-src 'self'` | npm audit, `npm audit signatures`, OSV-Scanner, dependency-review |
| T5 | Actions épinglées par SHA, `permissions: contents: read`, harden-runner, `persist-credentials: false` | Scorecard, Semgrep `p/github-actions`, CodeQL `actions` |
| T6 | Cosign keyless + provenance SLSA + SBOM attesté | `cosign verify`, `gh attestation verify` (voir SECURITY.md) |
| T7 | Gitleaks pre-commit + CI | job `secrets` |
| T8 | Polices `@fontsource` empaquetées, `Referrer-Policy: no-referrer` | E2E « aucune requête sortante », compteur du panneau Diagnostic |
| T9 | Bouton « Effacer toutes mes données locales » (`deleteDB`) ; aucune base créée sans usage | E2E F-34 et « aucune trace sans utilisation » |
| T10 | File d'analyse séquentielle avec délai de 10 s, `content-visibility`, arrêt après N erreurs consécutives | E2E « fichier corrompu » |
| T11 | `ObjectUrlRegistry` : révocation à chaque remplacement / suppression | `tests/unit/services.test.ts`, E2E « Object URLs révoquées » |
| T12 | `frame-ancestors 'none'` + `X-Frame-Options: DENY` | E2E « en-têtes », ZAP (règle 10020) |
| T13 | Nginx non-root (UID 101), `--read-only`, `--cap-drop=ALL`, image minimale épinglée par digest | Hadolint, Trivy config + image, smoke test CI (`id -u` = 101) |
| T14 | À configurer dans GitHub (protection de `main`, commits signés) | Scorecard (Branch-Protection, Signed-Releases) |
| T15 | `z.config({ jitless: true })` | Toute violation CSP fait échouer les tests E2E |
| T16 | Saisie explicite, validation `https:` | `tests/unit/schemas.test.ts`, E2E « URL distante » |

## 5. Risques résiduels acceptés
- Une extension navigateur malveillante a accès à tout : hors périmètre (modèle de menace standard du web).
- Les codecs du navigateur peuvent contenir des vulnérabilités de parsing : dépend des mises à jour du navigateur.
- Les métadonnées (noms de fichiers, historique) sont stockées en clair dans IndexedDB : protégées par le profil du navigateur et le bouton d'effacement, pas chiffrées (un chiffrement sans secret utilisateur n'apporterait rien).
- T14 (commits signés, protection de branche) dépend d'une configuration GitHub que le dépôt ne peut pas imposer seul.

## 6. Revue
| Date | Phase | Changements |
|---|---|---|
| 2026-12 | 01 | Création (T1 → T14) |
| 2026-12-12 | 04 | CI : CVE critiques de l'image de base corrigées (T13), sauvegarde WebKit privé réparée |
| 2026-12-11 | 04 | Ajout de T15 (eval d'une dépendance, détecté par les tests sous CSP), T16, T17 ; tableau d'état des mitigations |
