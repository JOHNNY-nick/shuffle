# Changelog

Ce fichier est maintenu par [release-please](https://github.com/googleapis/release-please) à partir des commits conventionnels.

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
