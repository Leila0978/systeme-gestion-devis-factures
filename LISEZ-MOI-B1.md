# Étape 3 — Partie 1 (B.1) : rôle Comptable et matrice des permissions

## Ce qui a été ajouté
- `database/migrations/b1_roles_comptable.sql` : 4 rôles, table `journal_audit`, 2 comptes de test (n'efface rien).
- `backend/src/permissions/` : `matrice.js` (le seul endroit où les droits sont écrits), `autoriser.js`, `jeton.js`, `audit.js`, `proprietaire.js`, `routes.js`.
- Toutes les routes passent par `autoriser('ressource', 'action')`, y compris `/api/tva` (`etats`, L).
- Écran : menus selon le rôle, page « Comptes et rôles », page « Accès refusé », message « Votre session a expiré ».
- `backend/tests/b1-acces.test.js` : 27 tests (résultats dans `backend/tests/resultats-b1.json`).
- Les anciens fichiers modifiés sont gardés dans `sauvegarde-avant-B1/`.

## Lancer (dans le terminal de VS Code, dossier du projet)
1. Migration :  `psql -d omc_db -f database/migrations/b1_roles_comptable.sql`
2. Dans `backend/.env`, ajouter la ligne :  `JWT_EXPIRES_IN=8h`
3. `cd backend` puis `npm install` puis `npm start`
4. Ouvrir http://localhost:8000 (ou le port de ton .env)

## Comptes de test
- Super-admin : superadmin@omc.be / SuperAdmin123!
- Comptable   : comptable@omc.be / Comptable123!

## Tests
`cd backend` puis `npm run test:b1`  → 27 tests réussis.
(Les tests créent quelques comptes de test dans la base.)
