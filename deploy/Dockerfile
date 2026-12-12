# syntax=docker/dockerfile:1.7
# Images de base épinglées par digest (S-33) — Dependabot (écosystème docker) les met à jour.
# Vérifier un digest : docker buildx imagetools inspect <image>

# ── Étape 1 : build ─────────────────────────────────────────────
FROM node:22-alpine@sha256:2dcba0c1231f6aeb65339ab6c76a46f4c1e5f697de5a48243abdcbf50edbc498 AS build
WORKDIR /app
COPY package.json package-lock.json ./
# S-22 : installation reproductible depuis le lockfile, sans scripts postinstall arbitraires
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY index.html vite.config.ts tsconfig.json ./
COPY public ./public
COPY src ./src
COPY deploy/security-headers.conf ./deploy/security-headers.conf
RUN npm run build

# ── Étape 2 : runtime minimal, non-root ─────────────────────────
FROM nginxinc/nginx-unprivileged:1.31-alpine@sha256:b5047b9b76845eac124358373c6852377c52e4b05834a47647e955dd91cb8f1e
LABEL org.opencontainers.image.title="shuffle" \
      org.opencontainers.image.description="Shuffle — lecteur vidéo local" \
      org.opencontainers.image.licenses="MIT"

# Correctifs de sécurité Alpine publiés depuis la construction de l'image amont
# (zlib, musl, OpenSSL, libxml2…, signalés par Trivy). Compromis assumé : moins de
# reproductibilité, mais une image à jour à chaque build ; le digest de base reste épinglé.
USER root
# hadolint ignore=DL3017
RUN apk upgrade --no-cache

COPY --chown=root:root --chmod=0644 deploy/nginx.conf /etc/nginx/conf.d/default.conf
# Directement dans /etc/nginx : un dossier créé par COPY --chmod=0644 n'est pas traversable
# par l'utilisateur 101 (Nginx échouait avec « Permission denied »).
COPY --chown=root:root --chmod=0644 deploy/security-headers.conf /etc/nginx/security-headers.conf
# Fichiers servis en lecture seule pour l'utilisateur nginx (propriété root)
COPY --from=build --chown=root:root --chmod=0755 /app/dist /usr/share/nginx/html

USER 101
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD ["wget", "-qO-", "http://127.0.0.1:8080/healthz"]

# Exécution recommandée (S-40) :
# docker run --read-only --tmpfs /tmp --cap-drop=ALL --security-opt=no-new-privileges \
#   -p 8080:8080 shuffle
