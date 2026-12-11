# Politique de sécurité

## Versions supportées
Seule la dernière version publiée reçoit des correctifs de sécurité.

## Signaler une vulnérabilité
Merci de **ne pas** ouvrir d'issue publique.
Utilisez l'onglet **Security → Report a vulnerability** du dépôt (GitHub Private Vulnerability Reporting).

Engagements :
- Accusé de réception sous 72 h
- Évaluation initiale sous 7 jours
- Correctif selon la sévérité : Critical 48 h · High 7 j · Medium 30 j · Low au mieux

Toute exception (faux positif, risque accepté) est tracée dans `.trivyignore` / `.semgrepignore` / `.gitleaks.toml` avec une justification, une date d'expiration et un lien vers une issue.

## Périmètre
Dans le périmètre : l'application (`src/`), sa configuration de déploiement (`deploy/`) et la chaîne CI/CD (`.github/`).
Hors périmètre : les extensions de navigateur, les vulnérabilités des décodeurs vidéo des navigateurs, les serveurs hébergeant des vidéos distantes ajoutées par l'utilisateur.

## Vérifier une image
```bash
cosign verify ghcr.io/<owner>/<repo>@sha256:<digest> \
  --certificate-identity-regexp "https://github.com/<owner>/<repo>/.github/workflows/release.yml@.*" \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com

gh attestation verify oci://ghcr.io/<owner>/<repo>@sha256:<digest> --owner <owner>
```
Les SBOM CycloneDX (dépendances npm et image) sont joints à chaque release GitHub.

## Modèle de confidentialité
Shuffle ne transmet aucun fichier ni aucune métadonnée : tout est traité et stocké localement dans votre navigateur (IndexedDB, métadonnées uniquement). Aucune télémétrie, aucun traceur, aucune police ni ressource tierce. Le bouton « Effacer toutes mes données locales » supprime l'intégralité de la base.
