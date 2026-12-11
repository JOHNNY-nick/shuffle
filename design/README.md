# Propositions de design — Shuffle

## Liens
| Source | Contenu | Lien |
|---|---|---|
| **Claude Design** | Canevas éditable, 3 directions (A, B, C) sur écran desktop 1280 px | https://claude.ai/artifact/UbYqEeXsJFNF5gr8L1gy86 |
| **Canva IA** | Planche de style (palette, typos, boutons, logo-type) | https://canva.link/5flnxijr38adbkp |
| **Canva IA** | Concept d'écran généré (image) | https://www.canva.com/M/MAHdaefhExU |

Les sources des artboards Claude Design sont dans `claude-design-sources/` (format `.dc.html`, ouvrables dans le canevas).

---

## Direction A — Nuit éditoriale *(recommandée)*
Prolongement direct de l'esthétique de la roadmap.

| Token | Valeur |
|---|---|
| Fond | `#0d0d0f` / surfaces `#131316`, `#1a1a1f` |
| Texte | `#e8e6e0` |
| Texte secondaire | `#9a988f` — **remplace `#6b6a65`** de la roadmap (contraste 3,6:1 → 6,7:1, conforme WCAG AA) |
| Accent | Lime `#c8f55a` (teal, ambre, violet en variantes) |
| Typo | DM Serif Display italique (logo), Outfit 300/400/500 (UI), DM Mono (méta-données) |

**Pourquoi :** identité forte, cohérente avec le dossier projet ; le mono pour les infos techniques (codec, résolution) colle au positionnement « outil de dev ».

## Direction B — Studio clair
Interface type « bibliothèque », navigation latérale, file d'attente en grille de vignettes.

| Token | Valeur |
|---|---|
| Fond | `#f6f5f1`, cartes `#ffffff`, bordures `#e2e0d8` |
| Encre | `#16161a`, secondaire `#5d5c57` |
| Accent | Bleu `#2f5bff` |
| Typo | Space Grotesk (titres), Inter (UI), JetBrains Mono |

**Pourquoi :** meilleure lisibilité de jour, met en avant le panneau « Vos données restent ici » (F-34). Bonne base pour un thème clair (F-42).

## Direction C — Mode cinéma
Vue plein écran immersive : titre géant, raccourcis clavier visibles, panneau latéral **Historique / Prochains tirages** qui rend visible la logique du shuffle (pile d'historique, tirage sans répétition), et un encart **Diagnostic** (CSP active, 0 requête sortante).

| Token | Valeur |
|---|---|
| Fond | `#050506` / `#121014` |
| Accent | Ambre `#f5a45a` |
| Typo | Syne 800 (titres), Outfit, DM Mono |

**Pourquoi :** la plus démonstrative pour un portfolio DevSecOps — la sécurité est *visible* dans l'UI.

---

## Recommandation
Base **A** pour l'application, **C** comme vue plein écran (F-12), et le panneau « données locales » de **B** intégré aux préférences.

## Rappels d'implémentation (sécurité / CSP)
- Polices **auto-hébergées** via `@fontsource/*` — les maquettes chargent Google Fonts uniquement pour la prévisualisation.
- Aucun style inline dans le code de production (CSP `style-src 'self'`) : traduire les tokens en custom properties CSS.
- Icônes en SVG inline dans les composants, pas de police d'icônes externe.
- Cibles tactiles ≥ 44 px, focus visible sur tous les contrôles.
