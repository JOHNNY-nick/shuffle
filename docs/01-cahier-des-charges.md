# Cahier des charges — Shuffle, lecteur vidéo local

| | |
|---|---|
| **Projet** | Shuffle — lecteur vidéo web avec mode aléatoire |
| **Version du document** | 1.0 — décembre 2026 |
| **Type** | Projet personnel d'apprentissage (développement web + DevSecOps) |
| **Durée estimée** | 8–12 semaines (6–10 semaines produit + ~2 semaines d'outillage DevSecOps réparties) |

---

## 1. Contexte et objectifs

### 1.1 Contexte
Les lecteurs vidéo grand public (VLC, lecteurs système) gèrent mal la lecture aléatoire d'une collection personnelle : shuffle biaisé, pas d'historique, pas de reprise de session. Les services en ligne exigent, eux, d'envoyer ses fichiers sur un serveur.

Shuffle est un lecteur **100 % côté navigateur** : les vidéos ne quittent jamais l'appareil de l'utilisateur.

### 1.2 Objectifs du projet
| # | Objectif | Indicateur de réussite |
|---|---|---|
| O1 | Livrer un lecteur vidéo fonctionnel avec shuffle non biaisé | Les 4 phases de la roadmap sont terminées |
| O2 | Apprendre et appliquer une chaîne DevSecOps complète | Pipeline CI/CD avec ≥ 6 contrôles de sécurité automatisés, bloquants |
| O3 | Constituer un projet vitrine pour un portfolio DevSecOps | Dépôt public documenté, badges, threat model, rapport de sécurité |
| O4 | Garantir la confidentialité par conception | Zéro requête réseau sortante contenant des données utilisateur |

### 1.3 Hors périmètre
- Comptes utilisateurs, authentification, back-end applicatif
- Streaming adaptatif (HLS/DASH), transcodage
- Synchronisation multi-appareils
- Application mobile native

---

## 2. Utilisateurs cibles

| Persona | Besoin principal |
|---|---|
| **Le collectionneur** — possède des centaines de clips, concerts, vidéos de famille | Redécouvrir sa collection au hasard, sans répétitions |
| **L'utilisateur soucieux de sa vie privée** | Lire ses fichiers sans les téléverser nulle part |
| **Le recruteur / relecteur technique** (cible secondaire) | Évaluer la qualité du code et de la chaîne de sécurité |

---

## 3. Exigences fonctionnelles

Priorisation **MoSCoW** : **M** = Must, **S** = Should, **C** = Could, **W** = Won't (cette version).

### 3.1 Chargement des médias
| ID | Exigence | Prio | Phase |
|---|---|---|---|
| F-01 | Charger une ou plusieurs vidéos via un sélecteur de fichiers | M | 2 |
| F-02 | Charger des vidéos par glisser-déposer sur la fenêtre | M | 2 |
| F-03 | Détecter et signaler les formats non lisibles (`canPlayType`) avant l'ajout | M | 2 |
| F-04 | Charger un dossier entier (`webkitdirectory` / File System Access API) | S | 3 |
| F-05 | Ajouter une vidéo via une URL distante MP4/WebM | C | 4 |

### 3.2 Lecture
| ID | Exigence | Prio | Phase |
|---|---|---|---|
| F-10 | Contrôles personnalisés : lecture/pause, barre de progression, volume, durée | M | 2 |
| F-11 | Passage automatique à la vidéo suivante (événement `ended`) | M | 2 |
| F-12 | Mode plein écran (Fullscreen API) | M | 3 |
| F-13 | Raccourcis clavier : Espace, ←/→ (±5 s), ↑/↓ (volume), M, F, N (suivant), P (précédent), S (shuffle) | S | 3 |
| F-14 | Vitesse de lecture (0,5× à 2×) | C | 4 |
| F-15 | Picture-in-Picture | C | 4 |

### 3.3 Playlist et shuffle
| ID | Exigence | Prio | Phase |
|---|---|---|---|
| F-20 | Afficher la playlist (nom, durée, miniature), élément actif mis en évidence | M | 2 |
| F-21 | Navigation suivant / précédent | M | 2 |
| F-22 | Shuffle **Fisher-Yates** (permutation équiprobable, aléa `crypto.getRandomValues`) | M | 3 |
| F-23 | Historique : « précédent » revient à la vidéo réellement jouée avant, même en shuffle | M | 3 |
| F-24 | Pas de répétition tant que toute la playlist n'a pas été jouée | M | 3 |
| F-25 | Modes de répétition : aucune / une vidéo / toute la playlist | M | 3 |
| F-26 | Réordonner la playlist par glisser-déposer (souris **et** clavier) | S | 3 |
| F-27 | Retirer une vidéo / vider la playlist | M | 2 |
| F-28 | Recherche / filtre dans la playlist | C | 4 |

### 3.4 Persistance
| ID | Exigence | Prio | Phase |
|---|---|---|---|
| F-30 | Sauvegarder les métadonnées de la playlist (nom, taille, durée, ordre) dans IndexedDB | M | 4 |
| F-31 | Mémoriser la position de lecture par vidéo et proposer la reprise | S | 4 |
| F-32 | Persister les préférences (volume, mode shuffle, mode répétition) | S | 4 |
| F-33 | Réassocier les fichiers au rechargement (handles File System Access ou re-sélection guidée) | S | 4 |
| F-34 | Bouton « Effacer toutes mes données locales » | M | 4 |
| F-35 | Export / import de la playlist en JSON (validé par schéma) | C | 4 |

### 3.5 Miniatures et finitions
| ID | Exigence | Prio | Phase |
|---|---|---|---|
| F-40 | Générer une miniature via `<canvas>` + `drawImage(video)` | S | 4 |
| F-41 | États vides, états de chargement, messages d'erreur explicites | M | 4 |
| F-42 | Thème sombre par défaut, thème clair optionnel | C | 4 |

---

## 4. Exigences non fonctionnelles

### 4.1 Performance
| ID | Exigence | Cible |
|---|---|---|
| NF-01 | Temps de chargement initial (LCP) | < 1,5 s sur connexion 4G simulée |
| NF-02 | Poids du bundle JS (gzip) | < 80 Ko |
| NF-03 | Playlist de 1 000 éléments fluide | 60 fps au scroll (liste virtualisée si nécessaire) |
| NF-04 | Score Lighthouse Performance | ≥ 90 |

### 4.2 Accessibilité
| ID | Exigence | Cible |
|---|---|---|
| NF-10 | Conformité | WCAG 2.2 niveau AA |
| NF-11 | Tous les contrôles utilisables au clavier, focus visible | 100 % |
| NF-12 | Contraste texte / fond | ≥ 4,5:1 (le gris `#6b6a65` de la roadmap est à rehausser) |
| NF-13 | Score Lighthouse Accessibility / axe-core | ≥ 95 / 0 violation critique |

### 4.3 Compatibilité
Chrome, Edge, Firefox, Safari — deux dernières versions majeures. Desktop prioritaire, responsive jusqu'à 360 px.

### 4.4 Qualité du code
| ID | Exigence |
|---|---|
| NF-20 | TypeScript en mode `strict` |
| NF-21 | Couverture de tests unitaires ≥ 80 % sur la logique métier (shuffle, historique, persistance) |
| NF-22 | Lint + formatage appliqués en pre-commit et en CI |
| NF-23 | Commits conventionnels, changelog généré automatiquement |

---

## 5. Exigences de sécurité (DevSecOps)

C'est le cœur pédagogique du projet. Référentiel : **OWASP ASVS 4.0 niveau 1** (+ quelques contrôles niveau 2) et **OWASP Top 10 2021**.

### 5.1 Sécurité applicative
| ID | Exigence | Référence |
|---|---|---|
| S-01 | Content Security Policy stricte : `default-src 'self'`, pas de `unsafe-inline` ni `unsafe-eval` pour les scripts | ASVS 14.4.3 |
| S-02 | En-têtes de sécurité : HSTS, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, COOP/CORP | ASVS 14.4 |
| S-03 | Aucun rendu de nom de fichier via `innerHTML` (risque XSS par nom de fichier forgé) — `textContent` uniquement ; Trusted Types activés | A03 Injection |
| S-04 | Validation stricte des données lues depuis IndexedDB et des imports JSON (schéma Zod) | A08 Intégrité |
| S-05 | URLs distantes : uniquement `https:`, schémas `javascript:` / `data:` refusés | A10 SSRF (côté client) |
| S-06 | Révocation systématique des Object URLs (`URL.revokeObjectURL`) | Hygiène mémoire |
| S-07 | Aléa du shuffle via `crypto.getRandomValues` | Bonne pratique |
| S-08 | Subresource Integrity (SRI) sur toute ressource tierce ; polices auto-hébergées (pas d'appel à Google Fonts) | A08, vie privée |

### 5.2 Chaîne d'approvisionnement logicielle
| ID | Exigence |
|---|---|
| S-20 | Analyse des dépendances (SCA) à chaque PR, blocage sur vulnérabilité *High/Critical* |
| S-21 | Mises à jour de dépendances automatisées (Dependabot ou Renovate) |
| S-22 | Lockfile obligatoire, installation par `npm ci` uniquement |
| S-23 | Génération d'un **SBOM** (CycloneDX) à chaque release |
| S-24 | Image conteneur signée (Cosign, keyless) + attestation de provenance **SLSA niveau 2+** |
| S-25 | Actions GitHub épinglées par SHA de commit |
| S-26 | Licences des dépendances vérifiées (liste d'autorisation) |

### 5.3 Pipeline et dépôt
| ID | Exigence |
|---|---|
| S-30 | Détection de secrets en pre-commit **et** en CI (Gitleaks) |
| S-31 | SAST à chaque PR (Semgrep + CodeQL) |
| S-32 | DAST sur l'environnement de préproduction (OWASP ZAP baseline) |
| S-33 | Scan de l'image conteneur (Trivy) et du Dockerfile / IaC (Trivy config, Hadolint) |
| S-34 | Branche `main` protégée : PR obligatoire, checks verts, commits signés |
| S-35 | Permissions des workflows au minimum (`permissions: read-all` par défaut) |
| S-36 | Score **OpenSSF Scorecard** ≥ 7/10 |
| S-37 | `SECURITY.md` avec politique de divulgation |

### 5.4 Exécution
| ID | Exigence |
|---|---|
| S-40 | Conteneur non-root, système de fichiers en lecture seule, image minimale |
| S-41 | TLS 1.2+ uniquement, note **A+** sur Mozilla Observatory et securityheaders.com |
| S-42 | Aucune télémétrie, aucun traceur tiers |

---

## 6. Contraintes

- **Budget : 0 €** — uniquement des outils gratuits / open source ou gratuits pour les dépôts publics (GitHub Actions, GHCR, Cloudflare Pages ou GitHub Pages, Fly.io free tier en option).
- **Ressources :** une personne, en temps partiel.
- **Données :** aucun fichier vidéo ne sort du navigateur (RGPD : pas de traitement côté serveur, donc pas de données personnelles collectées).
- **Hébergement :** site statique ; un conteneur Nginx durci sert d'exercice DevSecOps (déploiement optionnel).

---

## 7. Livrables

| Livrable | Phase |
|---|---|
| Dépôt Git public, README, badges CI / Scorecard | 0 |
| Pipeline CI/CD sécurisé opérationnel | 0 → 4 |
| Threat model (STRIDE) versionné | 1 |
| Application déployée en préproduction et production | 2 → 4 |
| SBOM + image signée + attestation de provenance | 4 |
| Rapport de sécurité final (résultats des scans, risques résiduels) | 4 |
| Article / billet de blog retraçant la démarche (portfolio) | 4 |

---

## 8. Planning

| Phase | Contenu produit | Contenu DevSecOps | Durée |
|---|---|---|---|
| **00 — Socle** | Init projet Vite + TS | Dépôt, protection de branche, pre-commit, Gitleaks, CI lint/test | 1 semaine |
| **01 — Fondations** | Apprentissage `<video>`, File API, codecs | Threat model STRIDE, SAST (Semgrep/CodeQL), SCA | 1–2 semaines |
| **02 — Lecteur de base** | F-01 → F-21, F-27 | CSP + en-têtes, Dockerfile durci, Trivy, déploiement préprod | 2–3 semaines |
| **03 — Shuffle & avancé** | F-22 → F-26, F-12, F-13 | DAST ZAP, tests de sécurité unitaires (XSS nom de fichier) | 2–3 semaines |
| **04 — Persistance & finitions** | F-30 → F-42 | SBOM, Cosign, SLSA, Scorecard, rapport final | 2 semaines |

---

## 9. Critères d'acceptation globaux

1. Toutes les exigences **M** sont implémentées et couvertes par au moins un test.
2. Le pipeline est vert sur `main` ; aucun finding *High/Critical* ouvert sans justification écrite.
3. Lighthouse ≥ 90 dans les quatre catégories.
4. Mozilla Observatory : A+.
5. Une revue DevTools (onglet Réseau) prouve qu'aucun fichier vidéo ni métadonnée n'est transmis.
6. Le threat model est à jour avec l'implémentation finale.

---

## 10. Risques projet

| Risque | Probabilité | Impact | Mitigation |
|---|---|---|---|
| Sur-investissement dans l'outillage au détriment du produit | Élevée | Moyen | Introduire les outils phase par phase (§ 8) |
| Faux positifs SAST décourageants | Moyenne | Faible | Fichier de suppression documenté, revue hebdo |
| Incompatibilité Safari (File System Access absent) | Élevée | Moyen | Repli sur re-sélection de fichiers (F-33) |
| Formats MKV/H.265 non lisibles | Élevée | Faible | Message clair (F-03), documenter la limite |
| Abandon par manque de temps | Moyenne | Élevé | Jalons courts, livrer une version utilisable dès la phase 02 |
