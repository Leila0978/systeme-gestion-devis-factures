# OMC – Anneessens & Co : devis, factures et module comptable

Application de gestion pour une entreprise de panneaux solaires : clients, devis, factures, envoi des factures (PDF par e-mail, PEPPOL), comptabilité (journaux, grand livre, balance, bilan) et état de TVA. Chaque utilisateur (super-admin, admin, comptable, client) n'accède qu'aux fonctions de son rôle.

**Architecture trois tiers :** écrans React (navigateur, aussi sur téléphone) → serveur Node.js / Express (l'API : droits et règles) → base PostgreSQL. Le serveur parle aussi à deux services extérieurs : le service e-mail et la plateforme PEPPOL de test.

Ce guide a été suivi et vérifié le 10/12/2026 sur un ordinateur Windows neuf.

## 1. Prérequis

- Windows avec PowerShell
- Node.js (version LTS), PostgreSQL 16 et Git

```powershell
git clone https://github.com/Leila0978/systeme-gestion-devis-factures.git
cd systeme-gestion-devis-factures
```

## 2. Préparer la base

Dans un terminal, depuis le dossier du projet. Remplacer `…` par le mot de passe PostgreSQL.

```powershell
cd database
$env:PGCLIENTENCODING = "UTF8"
$env:PGPASSWORD = "…"
$psql = "C:\Program Files\PostgreSQL\16\bin\psql.exe"
& $psql -U postgres -c "CREATE DATABASE omc_integ;"
& $psql -U postgres -d omc_integ -f schema.sql
& $psql -U postgres -d omc_integ -f migrations/b1_roles_comptable.sql
& $psql -U postgres -d omc_integ -f b2_02_tables_comptables.sql
& $psql -U postgres -d omc_integ -f b2_03_reference.sql
& $psql -U postgres -d omc_integ -f b2_04_evolution_existant.sql
& $psql -U postgres -d omc_integ -f b2_05_regles_metier.sql
& $psql -U postgres -d omc_integ -f 10_tva_etat.sql
& $psql -U postgres -d omc_integ -f consultations_comptables.sql
& $psql -U postgres -d omc_integ -c "DROP TABLE transmission_peppol;"
& $psql -U postgres -d omc_integ -f migrations/etape5_peppol.sql
& $psql -U postgres -d omc_integ -f test/etape5_donnees_demo.sql
```

Aucune ligne ne doit afficher le mot `ERROR`. La ligne `DROP TABLE` est provisoire : les parties 2 et 5 définissent chacune une table `transmission_peppol`, et c'est celle de la partie 5 que le code utilise.

## 3. Paramètres

Copier `backend\.env.example` en `backend\.env`, puis y mettre :

- `DB_NAME=omc_integ`, `DB_USER=postgres` et `DB_PASSWORD` (le mot de passe PostgreSQL) ;
- `JWT_SECRET` : un texte secret de votre choix (il signe le jeton de connexion) ;
- `PEPPOL_API_URL=http://localhost:4000`, `PEPPOL_API_KEY=cle-de-test` et `PEPPOL_TIMEOUT_MS=30000`.

Enregistrer le fichier. Il ne doit jamais être envoyé sur GitHub (il est dans `.gitignore`).

## 4. Lancer, dans cet ordre

Un terminal pour chacun, à laisser ouvert. Sous Windows, écrire `npm.cmd` et non `npm`.

| Ordre | Commandes | Message attendu |
|---|---|---|
| 1. Plateforme PEPPOL simulée | `cd backend` puis `npm.cmd install` puis `npm.cmd run peppol:simu` | « Plateforme PEPPOL simulée prête » (port 4000) |
| 2. Serveur | `cd backend` puis `npm.cmd start` | « Serveur OMC démarré », port 5000, « PEPPOL : Activé » |
| 3. Écrans | `cd frontend` puis `npm.cmd install` puis `npm.cmd start` | Le navigateur s'ouvre sur http://localhost:3000 |

## 5. Comptes de test

| Rôle | E-mail | Mot de passe |
|---|---|---|
| Super-admin | superadmin@omc.be | SuperAdmin123! |
| Admin | admin@omc.be | admin123 |
| Comptable | comptable@omc.be | Comptable123! |
| Client | jean.dupont@example.com | client123 |

Contrôle : connecté en admin, le tableau de bord affiche 5 clients et 7 factures de démonstration.

## 6. Tests automatiques

Depuis le dossier `backend` :

```powershell
npm.cmd run test:b1       # rôles et droits (partie 1)
npm.cmd run test:peppol   # PEPPOL (partie 5) ; psql doit être dans le PATH
npx jest tests/tva.unit.test.js   # calculs de TVA (partie 3)
```

## 7. En cas de problème

| Message ou symptôme | Cause | Solution |
|---|---|---|
| « password authentication failed » | Mot de passe PostgreSQL faux | Corriger `$env:PGPASSWORD` ou `DB_PASSWORD` |
| « port 5000 already in use » | Un ancien serveur tourne encore | Fermer son terminal, puis relancer |
| Le tableau de bord montre 0 facture | Le serveur lit une autre base | Vérifier `DB_NAME=omc_integ`, enregistrer `.env`, relancer le serveur |
| « npm.ps1 ne peut pas être chargé » | PowerShell bloque les scripts | Écrire `npm.cmd` au lieu de `npm` |

## 8. Sauvegarde et restauration

```powershell
& "C:\Program Files\PostgreSQL\16\bin\pg_dump.exe" -U postgres -F c -f "omc_2026-12-13.dump" omc_integ
& "C:\Program Files\PostgreSQL\16\bin\psql.exe" -U postgres -c "CREATE DATABASE omc_restaure;"
& "C:\Program Files\PostgreSQL\16\bin\pg_restore.exe" -U postgres -d omc_restaure "omc_2026-12-13.dump"
```

Garder les fichiers de sauvegarde hors du serveur.
