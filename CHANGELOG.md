# Changelog

Ce fichier est maintenu par [release-please](https://github.com/googleapis/release-please) à partir des commits conventionnels.

## [1.1.0](https://github.com/JOHNNY-nick/shuffle/compare/shuffle-v1.0.0...shuffle-v1.1.0) (2026-12-12)


### Features

* lecteur vidéo local Shuffle v1.0.0 avec chaîne DevSecOps complète ([789d241](https://github.com/JOHNNY-nick/shuffle/commit/789d24146ad657091bf50ec406d5fca15ebe1fa1))
* serveur local hors ligne (scripts/serve.mjs) ([a983298](https://github.com/JOHNNY-nick/shuffle/commit/a983298672574a62984a651795bfee24210d5a25))


### Bug Fixes

* conteneur IPv4, restauration fiable sous WebKit, tests robustes ([b8a8de5](https://github.com/JOHNNY-nick/shuffle/commit/b8a8de5ca1bfebb2871c6f856b6e6dfa37a3d2c1))
* miniatures en ArrayBuffer (Safari privé) et en-têtes nginx lisibles ([0c861db](https://github.com/JOHNNY-nick/shuffle/commit/0c861db17c281a4170e8bc074ab4920c1d2d1db3))
* ouverture du navigateur via execFile, sans shell ([f7a92d2](https://github.com/JOHNNY-nick/shuffle/commit/f7a92d22c59c6793e3caf06e383e09a540c45f08))

## 1.0.0 (2026-12-11)

### Fonctionnalités
- Lecteur vidéo local : fichiers, dossiers, glisser-déposer, URL https (F-01 → F-05)
- Contrôles personnalisés, passage automatique, plein écran « cinéma », raccourcis clavier, vitesse, image dans l'image (F-10 → F-15)
- Shuffle Fisher-Yates + `crypto.getRandomValues`, historique réel, sans répétition, modes de répétition, réordonnancement souris/clavier, filtre (F-20 → F-28)
- Persistance IndexedDB des métadonnées, reprise de lecture, préférences, réassociation des fichiers, effacement, export/import JSON (F-30 → F-35)
- Miniatures locales, états vides/erreurs, thème clair (F-40 → F-42)

### Sécurité
- CSP stricte + Trusted Types, en-têtes HTTP, validation Zod, conteneur Nginx non-root
- Pipeline : Gitleaks, Semgrep, CodeQL, npm audit, OSV-Scanner, licences, Hadolint, Trivy, ZAP, Lighthouse, axe-core
- Release : SBOM CycloneDX, Cosign keyless, provenance SLSA
