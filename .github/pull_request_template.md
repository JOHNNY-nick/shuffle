## Objet

<!-- Quoi et pourquoi. Titre de PR au format « commit conventionnel » (feat:, fix:, chore:…). -->

## Exigences concernées

<!-- ex. F-22, S-03 -->

## Sécurité

- [ ] Aucune nouvelle source de HTML sérialisé (`innerHTML`, `insertAdjacentHTML`…) : DOM construit via `src/ui/dom.ts`
- [ ] Toute nouvelle donnée externe (fichier, URL, JSON, IndexedDB) est validée par un schéma Zod
- [ ] Aucune nouvelle origine réseau ; la CSP n'est pas assouplie (sinon : ADR + justification)
- [ ] Nouvelle dépendance : licence autorisée, maintenance active, alternative native envisagée
- [ ] Threat model (`docs/03-threat-model.md`) mis à jour si la surface d'attaque change

## Tests

- [ ] Tests unitaires / E2E ajoutés ou mis à jour
