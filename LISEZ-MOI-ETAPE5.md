# Étape 5 — Intégration PEPPOL et essais

Équipe : Faris Dina, Hamza Afkir, El Bouaicha Majdi.

## Ce qui a été ajouté

- `database/migrations/etape5_peppol.sql` : paramètres du vendeur dans la fiche entreprise (`societe`),
  table `transmission_peppol` avec la règle anti-doublon, historique des statuts, vue `v_facture_peppol`.
  Migration additive : elle n'efface rien et peut être relancée.
- `backend/src/peppol/` : le module PEPPOL.
  - `controles.js` : contrôles avant envoi C0 à C6 (vendeur complet, client professionnel, n° de TVA valide,
    client dans l'annuaire, montants cohérents, pas de transmission active, droits de la matrice).
  - `ubl.js` : XML UBL PEPPOL BIS Billing 3.0, une `InvoiceLine` par ligne, un `TaxSubtotal` par taux.
  - `lecture.js` : lecture unique de la facture (TC-12).
  - `transmission.service.js` : envoi en deux temps, renvois sans doublon, statuts, paramètres du vendeur
    (modification notée dans `journal_audit`).
  - `connecteur.js` : **le seul fichier à adapter** pour la plateforme de l'enseignant.
  - `plateforme-simulee.js` : plateforme PEPPOL de test locale, en attendant celle de l'enseignant.
- `backend/src/controllers/peppol.controller.js` et `backend/src/routes/peppol.routes.js` : nouvelles routes.
- `frontend/src/pages/Factures.js` : le bouton PEPPOL affiche le vrai statut et les messages du serveur.
- `backend/tests/peppol/` : 18 essais automatisés et leur jeu de données.
- Les anciens fichiers modifiés sont gardés dans `sauvegarde-avant-etape5/`.

## Lancer

Dans le terminal, depuis le dossier du projet :

1. Migrations (une seule fois) :
   ```
   psql -U postgres -d omc_db -f database/migrations/b1_roles_comptable.sql
   psql -U postgres -d omc_db -f database/migrations/etape5_peppol.sql
   ```
   Si `psql` est introuvable : `/Library/PostgreSQL/16/bin/psql` à la place de `psql`.
2. Dans `backend/.env` :
   ```
   PEPPOL_API_URL=http://localhost:4000
   PEPPOL_API_KEY=cle-de-test
   PEPPOL_TIMEOUT_MS=30000
   PEPPOL_TEST_DB=omc_peppol_test
   ```
3. Trois terminaux :
   - plateforme simulée : `cd backend` puis `npm run peppol:simu` (tableau de bord : http://localhost:4000)
   - backend : `cd backend` puis `npm install` puis `npm run dev`
   - frontend : `cd frontend` puis `npm install` puis `npm start` (http://localhost:3000)

## Routes

| Méthode | Route | Droit (matrice) |
|---|---|---|
| POST | `/api/peppol/facture/:id/send` | peppol C |
| GET | `/api/peppol/facture/:id/xml` | peppol L |
| GET | `/api/peppol/facture/:id/status` | peppol L |
| GET | `/api/peppol/transmissions` | peppol L |
| GET | `/api/peppol/transmissions/:id/historique` | peppol L |
| POST | `/api/peppol/transmissions/:id/actualiser` | peppol L |
| GET | `/api/peppol/vendeur` | entreprise L |
| PUT | `/api/peppol/vendeur` | entreprise M (super-admin) |

## Essais automatisés

`cd backend` puis `npm run test:peppol` → 18 essais. Ils utilisent une base séparée (`omc_peppol_test`),
vidée et rechargée à chaque série : la base de l'application n'est jamais touchée.
Preuves dans `backend/tests/peppol/resultats/`.

## Passer à la plateforme de l'enseignant

1. Remplacer `PEPPOL_API_URL` et `PEPPOL_API_KEY` dans `backend/.env`.
2. Si son API n'a pas la forme supposée (envoi du XML, réponse JSON avec un statut), adapter `connecteur.js`.
3. Mettre dans la fiche entreprise et dans la fiche de SolarPro les identifiants de test fournis.

## Points connus

- La conversion devis → facture ne copie pas encore les lignes dans `ligne_facture` (TC-12).
  En attendant, le XML reprend les lignes du devis et l'écran affiche un avertissement.
- Une remise globale en % sur le devis rend les lignes différentes du total HT : l'envoi est alors
  refusé par le contrôle C4, en attendant la règle de répartition de la remise.
