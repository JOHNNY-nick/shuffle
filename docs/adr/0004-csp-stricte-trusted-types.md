# ADR-0004 — CSP stricte + Trusted Types

- Statut : accepté
- Date : 2026-12-11

## Contexte et problème

Le principal vecteur d'attaque applicatif est le XSS par nom de fichier (menace T1). Un script injecté pourrait lire toutes les vidéos chargées.

## Décision

Politique servie par en-tête HTTP (source unique : `deploy/security-headers.conf`) :

- `script-src 'self'`, `style-src 'self'` : ni `unsafe-inline` ni `unsafe-eval` ; aucun style inline (valeurs dynamiques via custom properties CSSOM).
- `connect-src 'self'` : l'exfiltration par `fetch` est bloquée, même si une dépendance était compromise (T4).
- `media-src 'self' blob: https:` : Object URLs locales + vidéos distantes HTTPS (F-05).
- `require-trusted-types-for 'script'; trusted-types 'none'` : aucun sink DOM n'accepte de chaîne et aucune politique ne peut être créée.
- `frame-ancestors 'none'`, `base-uri 'none'`, `form-action 'none'`, `object-src 'none'`, `worker-src 'none'`.

Écarts assumés par rapport au cahier technique initial : `img-src` sans `data:` et `worker-src 'none'` (inutilisés) ; `trusted-types 'none'` au lieu de `default`.

## Conséquences

- ✅ Les tests E2E tournent sous la même CSP que la production (`vite preview` relit le même fichier) : toute violation CSP fait échouer la suite.
- ✅ Constat fait grâce à cette contrainte : **Zod v4 sonde `new Function`** pour compiler ses validateurs. Le mode `z.config({ jitless: true })` supprime cette tentative d'eval et la violation associée.
- ⚠️ `upgrade-insecure-requests` est retiré uniquement pour `vite preview` en HTTP local (WebKit réécrit sinon `localhost` en https).
- ⚠️ Lecture de vidéos distantes : `media-src https:` élargit la politique ; à retirer si F-05 est abandonné.
