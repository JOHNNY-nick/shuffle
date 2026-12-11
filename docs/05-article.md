# Construire un lecteur vidéo « shuffle » en DevSecOps : ce que la sécurité m'a appris sur un projet sans serveur

*Retour d'expérience — décembre 2026*

Shuffle est un lecteur vidéo qui tourne entièrement dans le navigateur. On lui donne un dossier de clips, il les lit dans un ordre vraiment aléatoire, se souvient où l'on s'était arrêté, et **n'envoie rien nulle part**. Il n'y a pas de back-end, pas de compte, pas de base de données côté serveur.

Pourquoi alors une démarche DevSecOps complète ? Parce qu'« aucun serveur » ne veut pas dire « aucune surface d'attaque ». Cet article résume ce qui a compté.

## 1. Le mélange : plus subtil qu'il n'y paraît

Le réflexe `playlist.sort(() => Math.random() - 0.5)` produit un ordre **biaisé** : certaines permutations sortent nettement plus souvent que d'autres. Le projet utilise donc :

- **Fisher-Yates**, où chaque permutation a exactement la même probabilité ;
- un tirage d'entier **par rejet** sur `crypto.getRandomValues`, pour éliminer le biais de modulo ;
- une règle ESLint qui **interdit `Math.random`** dans tout le dépôt.

Ce n'est pas qu'une affaire de principe : un test du χ² sur 60 000 tirages vérifie l'uniformité, et le même test **échoue** sur la version `sort()`. C'est le genre de preuve qu'un relecteur apprécie.

Le shuffle « sans répétition » repose sur une file de lecture modélisée en fonctions pures (`next`, `previous`, `jumpTo`…). Le bouton « précédent » remonte l'historique réel, même en mode aléatoire. Cette logique est couverte à 100 % par les tests unitaires.

## 2. La menace principale tient dans un nom de fichier

Le scénario d'attaque le plus réaliste est le **XSS par nom de fichier** : un fichier nommé `<img src=x onerror=alert(1)>.mp4`, rendu avec `innerHTML`, exécute du code. Ce code aurait alors accès à **toutes les vidéos chargées**.

La défense est en profondeur :

1. **Pas d'API de rendu HTML dans le code.** Le DOM est construit avec un petit utilitaire qui n'accepte que du texte (`textContent`) et refuse les attributs `on*` et `style`.
2. **ESLint** (`no-unsanitized`) interdit `innerHTML` et ses variantes.
3. **Trusted Types** avec `trusted-types 'none'` : le navigateur lui-même refuse toute chaîne envoyée vers un sink HTML.
4. **CSP stricte** : `script-src 'self'`, sans `unsafe-inline` ni `unsafe-eval`, et `connect-src 'self'`, qui empêche l'exfiltration même si une dépendance était compromise.
5. Un **test E2E** charge ce fichier piégé dans trois navigateurs et vérifie que le nom s'affiche littéralement et qu'aucun `alert` ne se déclenche.

## 3. Tester sous la vraie CSP change tout

Les tests de bout en bout tournent avec **exactement les en-têtes de production** : la configuration Nginx est l'unique source, relue par le serveur de test. Toute violation CSP fait échouer la suite.

Cette contrainte a payé dès la première exécution. Une violation Trusted Types apparaissait au chargement, sans qu'aucune ligne du projet n'utilise `eval`. La cause : **Zod v4 essaie `new Function(...)`** pour compiler ses validateurs plus vite. La CSP bloquait déjà l'appel, mais la tentation aurait été d'assouplir la politique. Une option de configuration (`jitless`) a réglé le problème proprement, et la menace est désormais dans le threat model.

Leçon : **une CSP stricte ne sert pas qu'à bloquer des attaques, elle sert aussi d'audit permanent des dépendances.**

## 4. Les données locales ne sont pas des données de confiance

IndexedDB stocke la playlist (des métadonnées seulement, jamais les vidéos). Mais ce stockage est modifiable par n'importe quel script de la même origine, et par l'utilisateur via les DevTools. Tout ce qui en sort est donc revalidé par des **schémas Zod stricts** : une clé inconnue, une URL `javascript:` ou une valeur non finie invalident l'enregistrement, qui est ignoré et journalisé. Même traitement pour les playlists importées en JSON, dont la taille est vérifiée **avant** le parsing.

Petit bonus vie privée : la base n'est créée qu'au premier ajout de vidéo. Une simple visite ne laisse aucune trace dans le navigateur.

## 5. La chaîne d'approvisionnement, vrai sujet d'un projet statique

Pour une application sans serveur, le risque principal se trouve en amont : une dépendance npm ou une action GitHub compromise. Les mesures :

- **2 dépendances de production** seulement (`zod`, `idb`), installation par `npm ci --ignore-scripts`, vérification des signatures du registre ;
- **actions GitHub épinglées par SHA**, permissions minimales job par job, `persist-credentials: false` ;
- SAST (Semgrep, CodeQL), SCA (npm audit, OSV-Scanner, dependency-review), contrôle des licences ;
- image Nginx **non-root**, en lecture seule, images de base épinglées par digest, scannée par Trivy, testée par OWASP ZAP ;
- à chaque release : **SBOM CycloneDX**, signature **Cosign keyless** (aucune clé à gérer) et **provenance SLSA**.

## 6. Performance et accessibilité : des exigences comme les autres

Sans framework, l'application pèse **43 Ko de JavaScript gzip** et obtient **100 dans les quatre catégories Lighthouse** en profil mobile, avec un LCP de 0,8 s. Les polices sont auto-hébergées : aucun appel à Google Fonts, donc ni fuite d'IP ni exception CSP.

L'accessibilité est vérifiée par axe-core dans les tests E2E : contrôle complet au clavier, y compris le **réordonnancement de la playlist** avec les flèches, annoncé aux lecteurs d'écran.

## Ce que je referais autrement

- Introduire la CSP stricte **dès le premier jour** : elle a révélé un problème qu'aucun scanner n'avait signalé.
- Écrire la logique de file de lecture en fonctions pures avant toute UI : c'est la partie la plus subtile, et la plus facile à tester ainsi.
- Prévoir tôt les différences entre navigateurs (WebKit traite `localhost` différemment avec `upgrade-insecure-requests`, Firefox met en cache des URL `blob:` révoquées) : les tests multi-navigateurs les ont révélées, pas la lecture des specs.

Le code, le threat model, les ADR et le rapport de sécurité sont dans le dépôt.
