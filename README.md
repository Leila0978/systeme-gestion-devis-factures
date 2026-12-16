# OMC – Anneessens & Co : devis, factures et module comptable

Application de gestion pour une entreprise de panneaux solaires : clients, devis, factures, envoi des factures (PDF par e-mail, PEPPOL), comptabilité (journaux, grand livre, balance, bilan) et état de TVA. Chaque utilisateur (super-admin, admin, comptable, client) n'accède qu'aux fonctions de son rôle.

**Architecture trois tiers :** écrans React (navigateur, aussi sur téléphone) → serveur Node.js / Express (l'API : droits et règles) → base PostgreSQL. Le serveur parle aussi à deux services extérieurs : le service e-mail et la plateforme PEPPOL de test.

Ce guide a été suivi et vérifié le 16/12/2026 sur Windows, avec la version de `main`. Pour un Mac, voir la section 10.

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
$env:PGPASSWORD = '…'
$psql = "C:\Program Files\PostgreSQL\16\bin\psql.exe"
& $psql -U postgres -c "DROP DATABASE IF EXISTS omc_integ WITH (FORCE);"
& $psql -U postgres -c "CREATE DATABASE omc_integ;"
& $psql -U postgres -d omc_integ -f schema.sql
& $psql -U postgres -d omc_integ -f migrations/b1_roles_comptable.sql
& $psql -U postgres -d omc_integ -f b2_02_tables_comptables.sql
& $psql -U postgres -d omc_integ -f b2_03_reference.sql
& $psql -U postgres -d omc_integ -f migrations/plan_comptable_pcmn.sql
& $psql -U postgres -d omc_integ -f b2_04_evolution_existant.sql
& $psql -U postgres -d omc_integ -f b2_05_regles_metier.sql
& $psql -U postgres -d omc_integ -f b2_11_paiement.sql
& $psql -U postgres -d omc_integ -f 10_tva_etat.sql
& $psql -U postgres -d omc_integ -f consultations_comptables.sql
& $psql -U postgres -d omc_integ -f migrations/journaux_notes_credit.sql
& $psql -U postgres -d omc_integ -f migrations/solde_tva_ajustement.sql
& $psql -U postgres -d omc_integ -f migrations/ecritures_acompte_achat.sql
& $psql -U postgres -d omc_integ -f migrations/etape5_peppol.sql
& $psql -U postgres -d omc_integ -f migrations/archivage_factures.sql
& $psql -U postgres -d omc_integ -f migrations/exercice_date_libre.sql
& $psql -U postgres -d omc_integ -f test/etape5_donnees_demo.sql
& $psql -U postgres -d omc_integ -f test/scenario_prof.sql
& $psql -U postgres -d omc_integ -f test/donnees_bilan_annuel.sql
& $psql -U postgres -d omc_integ -f ../deploiement/vendeur-peppyrus.sql
```

Aucune ligne ne doit afficher le mot `ERROR` (les lignes `NOTICE` sont normales). La ligne `DROP DATABASE` efface une ancienne base `omc_integ` : elle sert à repartir de zéro.

## 3. Paramètres

Copier `backend\.env.example` en `backend\.env`, puis y mettre :

- `DB_NAME=omc_integ`, `DB_USER=postgres` et `DB_PASSWORD` (le mot de passe PostgreSQL) ;
- `JWT_SECRET` : un texte secret de votre choix (il signe le jeton de connexion) ;
- `PEPPOL_API_URL=http://localhost:4000`, `PEPPOL_API_KEY=cle-de-test` et `PEPPOL_TIMEOUT_MS=30000` ;
- `EMAIL_USER=omc.projet.si2026@gmail.com` et `EMAIL_PASSWORD` : le mot de passe d'application de 16 lettres, sans espaces (donné en privé). Sans ces deux lignes, l'application fonctionne, mais n'envoie pas d'e-mail.

Facultatif :

- `MODULE_COMPTABLE=0` coupe le module comptable : devis, factures, PDF, e-mail et PEPPOL fonctionnent toujours, sans écriture comptable (voir `docs/MODULE-COMPTABLE.md`). `1` ou absent : module activé.
- `PEPPOL_FOURNISSEUR=peppyrus` et `PEPPOL_API_KEY=<clé du portail customer.test.peppyrus.be>` envoient les factures sur l'environnement de test de Peppyrus au lieu de la plateforme simulée.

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

Contrôle : sur une base neuve, connecté en admin, le tableau de bord affiche 7 clients, 10 devis et 11 factures émises (montant dû : 14 565,70 €).

## 6. Tests automatiques

Depuis le dossier `backend` :

```powershell
npm.cmd run test:b1       # rôles et droits (partie 1)
npm.cmd run test:compta   # paiement, note de crédit, balance, bilan (partie 2)
npm.cmd run test:scenarios # scénarios complets : inscription, particulier, professionnel (23 tests)
npm.cmd run test:ecritures # acompte, solde, notes de crédit vente et achat, amortissement, emprunt (19 tests)
npm.cmd run test:archivage # archivage légal : PDF/XML figés, modification en base détectée (11 tests)
npm.cmd run test:concordance # mêmes montants dans le PDF, le XML et la base (4 tests)
npm.cmd run test:peppol   # PEPPOL (partie 5) ; psql doit être dans le PATH
npm.cmd run test:tva      # calculs et état de TVA (partie 3), sur la base omc_tva (voir ci-dessous)
npm.cmd run test:peppyrus # connecteur Peppyrus, sans réseau : 6 essais
```

`test:tva` utilise sa propre base de test, `omc_tva`. La créer une fois, depuis le dossier `database`, dans le terminal de la section 2 :

```powershell
& $psql -U postgres -c "DROP DATABASE IF EXISTS omc_tva WITH (FORCE);"
& $psql -U postgres -c "CREATE DATABASE omc_tva;"
& $psql -U postgres -d omc_tva -f schema.sql
& $psql -U postgres -d omc_tva -f test/00_echafaudage_partie2_TEST.sql
& $psql -U postgres -d omc_tva -f 10_tva_etat.sql
& $psql -U postgres -d omc_tva -f test/20_jeu_test_tva_T4_2026.sql
```

Les tests ajoutent des données à la base : avant une démonstration, refaire la section 2.

## 7. En cas de problème

| Message ou symptôme | Cause | Solution |
|---|---|---|
| « password authentication failed » | Mot de passe PostgreSQL faux | Corriger `$env:PGPASSWORD` ou `DB_PASSWORD` |
| « port 5000 already in use » | Un ancien serveur tourne encore | Fermer son terminal, puis relancer |
| Le tableau de bord montre 0 facture | Le serveur lit une autre base | Vérifier `DB_NAME=omc_integ`, enregistrer `.env`, relancer le serveur |
| « npm.ps1 ne peut pas être chargé » | PowerShell bloque les scripts | Écrire `npm.cmd` au lieu de `npm` |
| « Facture créée — e-mail non envoyé » et « Invalid login: 535 » dans le terminal du serveur | Mot de passe d'application faux, ou créé sur un autre compte Google | Recréer le mot de passe d'application sur le compte du projet, corriger `EMAIL_PASSWORD`, relancer le serveur |

## 8. Version en ligne (téléphone, démonstration)

L'application tourne aussi en ligne, gratuitement : **https://systeme-gestion-devis-factures.onrender.com** (mêmes comptes de test qu'à la section 5).

- Site et API : un service gratuit Render, relié à la branche `main` (chaque `git push` redéploie en 4 à 5 minutes).
- Base : PostgreSQL gratuit chez Neon. Pour la remettre à zéro avec le scénario du prof : `bash deploiement/charger-base-en-ligne.sh "<adresse Neon>"`.
- La plateforme PEPPOL simulée tourne dans le même service (`PEPPOL_SIMU_INTEGRE=1`) ; l'envoi d'e-mails est désactivé en ligne.
- Le service gratuit s'endort après 15 minutes sans visite : la première ouverture prend environ une minute.

Détails : `deploiement/LISEZ-MOI.md`.

## 9. Sauvegarde et restauration

```powershell
& "C:\Program Files\PostgreSQL\16\bin\pg_dump.exe" -U postgres -F c -f "omc_2026-12-13.dump" omc_integ
& "C:\Program Files\PostgreSQL\16\bin\psql.exe" -U postgres -c "CREATE DATABASE omc_restaure;"
& "C:\Program Files\PostgreSQL\16\bin\pg_restore.exe" -U postgres -d omc_restaure "omc_2026-12-13.dump"
```

Garder les fichiers de sauvegarde hors du serveur.

## 10. Installation sur Mac

Installation vérifiée sur Mac le 14/12/2026 (PostgreSQL 17). Le script `install-mac.sh` remplace les étapes 2 et 3 : il crée la base `omc_integ`, charge les scripts SQL, crée `backend/.env` et lance `npm install`.

**Prérequis :** Node.js (version LTS), Git et PostgreSQL (installeur EDB, ou `brew install postgresql@16`).

**1. Récupérer le projet**

```bash
git clone https://github.com/Leila0978/systeme-gestion-devis-factures.git
cd systeme-gestion-devis-factures
```

**2. Lancer l'installation.** Le Terminal du Mac utilise zsh. Saisir d'abord le mot de passe PostgreSQL (rien ne s'affiche en le tapant), puis lancer le script. Ce sont deux commandes à coller l'une après l'autre, pas ensemble :

```zsh
read -s "PGPASSWORD?Mot de passe PostgreSQL : "
```

```zsh
export PGPASSWORD
PGUSER=postgres PATH="/Library/PostgreSQL/17/bin:$PATH" bash install-mac.sh
```

Le message final doit être « Installation terminée ». Le `PATH=...` sert seulement avec l'installeur EDB ; avec Homebrew, l'enlever. Il faut écrire `bash install-mac.sh` et non `./install-mac.sh` (le fichier n'est pas exécutable).

**3. Mot de passe dans `backend/.env`.** Le script laisse `DB_PASSWORD=` vide : l'ouvrir et écrire le mot de passe PostgreSQL après le signe `=`. `JWT_SECRET` est déjà généré. Pour l'envoi d'e-mails, ajouter `EMAIL_USER` et `EMAIL_PASSWORD` comme à la section 3. Ce fichier ne doit jamais être envoyé sur GitHub.

**4. Lancer l'application.** Suivre les sections 4 et 5 avec `npm` à la place de `npm.cmd` : un onglet du Terminal par commande (Cmd + T pour en ouvrir un). Le module comptable peut être coupé avec `MODULE_COMPTABLE=0` dans `backend/.env` (voir `docs/MODULE-COMPTABLE.md`).

**En cas de problème sur Mac**

| Message ou symptôme | Cause | Solution |
|---|---|---|
| « psql introuvable » | `psql` n'est pas dans le PATH | Garder `PATH="/Library/PostgreSQL/17/bin:$PATH"` devant la commande, ou `brew install postgresql@16` |
| « permission denied » sur `./install-mac.sh` | Le fichier n'est pas exécutable | Écrire `bash install-mac.sh` |
| « no coprocess » avec `read -p` | zsh ne connaît pas cette option | Utiliser `read -s "PGPASSWORD?..."` comme ci-dessus |
| Le script échoue avec l'utilisateur du Mac | Il utilise le nom du Mac comme utilisateur PostgreSQL | Ajouter `PGUSER=postgres` devant la commande |
| « EADDRINUSE » sur le port 5000 | Le Mac utilise ce port pour AirPlay | Réglages Système > Général > AirDrop et Handoff > désactiver « Récepteur AirPlay » (à réactiver ensuite si besoin) |
