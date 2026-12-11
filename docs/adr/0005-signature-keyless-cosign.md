# ADR-0005 — Signature keyless (Sigstore) plutôt qu'une clé gérée

- Statut : accepté
- Date : 2026-12-11

## Contexte et problème

L'image conteneur publiée sur GHCR doit être signée (S-24) pour empêcher une substitution (menace T6).

## Options envisagées

1. Clé Cosign générée et stockée en secret GitHub
2. Signature keyless : certificat éphémère émis par Fulcio à partir du jeton OIDC du workflow, inscrit dans le journal de transparence Rekor

## Décision

Option 2, avec en complément une attestation de provenance SLSA (`actions/attest-build-provenance`) et un SBOM CycloneDX attesté (`cosign attest`).

## Conséquences

- ✅ Aucun secret à stocker, faire tourner ou laisser fuiter ; budget 0 €.
- ✅ La signature prouve **quel workflow** a produit l'image : la vérification fixe l'identité (`--certificate-identity-regexp …/release.yml@…`) et l'émetteur OIDC.
- ⚠️ Dépendance à l'infrastructure publique Sigstore ; les métadonnées de signature (nom du dépôt, workflow) sont publiques.
