# Architecture — OMC / Anneessens & Co

*Mis à jour le 17/12/2026 : application de devis et factures avec le module comptable.*

L'application garde l'architecture en trois couches de l'application existante : les **écrans** (React), le **serveur** (Node.js / Express) et la **base de données** (PostgreSQL). Le module comptable s'ajoute au serveur et à la base existants.

```mermaid
flowchart TD
    N["Navigateur<br/>PC ou téléphone"] --> E["Écrans — React<br/>dossier frontend"]
    E -- "API REST : JSON + jeton de connexion" --> S["Serveur — Node.js / Express<br/>dossier backend"]
    S -- "SQL, requêtes paramétrées" --> B[("Base — PostgreSQL 16<br/>dossier database")]
    S -.-> M["Service e-mail<br/>facture en PDF"]
    S -.-> P["PEPPOL<br/>facture en XML UBL"]
```

## 1. Technologies

| Couche | Outils | Pourquoi |
|---|---|---|
| Écrans | React 18.2, React Router 6, axios | Déjà utilisés par l'application existante ; s'ouvrent dans le navigateur, aussi sur téléphone. |
| Serveur | Node.js, Express 4.18, Sequelize 6, jsonwebtoken, bcryptjs, nodemailer, pdfkit | Même langage (JavaScript) que les écrans ; on reprend l'existant au lieu de tout refaire. |
| Base | PostgreSQL 16 | Transactions, contraintes et déclencheurs (triggers) : les règles comptables sont garanties même si une demande ne passe pas par l'écran. |
| Tests | Jest 29 et node:test | Tests automatiques de l'API, lancés depuis le dossier `backend` (README, section 6). |

## 2. Où tourne l'application

| | En local | En ligne |
|---|---|---|
| Écrans | `frontend`, port 3000 | site compilé, servi par le serveur sur Render |
| Serveur | `backend`, port 5000 | service web Render, relié à la branche `main` |
| Base | PostgreSQL sur le PC, base `omc_integ` | PostgreSQL chez Neon |
| PEPPOL | plateforme simulée, port 4000 | plateforme simulée intégrée au serveur |

Installation en local : `README.md`. Version en ligne : `deploiement/LISEZ-MOI.md`.

## 3. Trajet d'une demande

Exemple : l'admin transforme un devis accepté en facture. Le serveur fait trois contrôles avant d'écrire dans la base.

```mermaid
sequenceDiagram
    actor A as Admin
    participant E as Écrans (React)
    participant S as Serveur (Express)
    participant B as Base (PostgreSQL)
    A->>E: clique « Facturer »
    E->>S: POST /api/devis/12/convertir-facture + jeton
    Note over S: 1. Jeton valide ? sinon 401
    Note over S: 2. Rôle autorisé ? sinon 403
    S->>B: lire le devis
    B-->>S: le devis et son statut
    Note over S: 3. Devis accepté ? sinon 422
    S->>B: facture + écriture de vente
    B-->>S: enregistrées
    S-->>E: 201 facture créée
```

| Étape | Fichier |
|---|---|
| La demande arrive sur `/api/devis` | `backend/src/server.js` |
| La route demande le droit « créer » sur les factures | `backend/src/routes/devis.routes.js` |
| Contrôle du jeton (401) puis du rôle (403) | `backend/src/permissions/autoriser.js`, `matrice.js`, `jeton.js` |
| Règle métier (422), puis écriture en base | `backend/src/controllers/devis.controller.js` |
| Règles garanties par la base | `database/b2_05_regles_metier.sql` |

## 4. Rôles et droits

Les droits sont écrits une seule fois, dans `backend/src/permissions/matrice.js` (C = créer, L = lire, M = modifier, V = valider). Le serveur les contrôle à chaque demande ; l'écran les reçoit par `GET /api/permissions/moi` pour n'afficher que les menus autorisés. Masquer un menu ne protège pas : la vraie protection est le refus 403 du serveur.

| Rôle | Ce qu'il fait |
|---|---|
| Super-admin | Comptes et rôles, journal d'audit ; lit la comptabilité. |
| Admin | Clients, devis, factures, paiements, envoi PEPPOL ; pas d'accès à la comptabilité ni à la TVA. |
| Comptable | Écritures, achats, journaux, grand livre, balance, bilan, TVA ; lit les factures ; ne voit ni les clients ni les devis. |
| Client | Ses propres devis et factures ; accepte ou refuse son devis. |

Le jeton de connexion contient seulement le numéro du compte et expire (8 heures par défaut, réglage `JWT_EXPIRES_IN`). Le rôle est relu dans la base à chaque demande : un changement de rôle s'applique tout de suite.

## 5. Règles comptables

| Règle | Où elle est garantie |
|---|---|
| Débit = crédit | L'écran affiche l'écart ; le serveur refuse (422) ; la base refuse la validation d'une écriture déséquilibrée. |
| Une facture émise ne se modifie pas | Base : correction par une note de crédit liée à la facture. |
| Un devis accepté ne se modifie pas | Serveur (422) et base : modification par un avenant. |
| Une écriture validée ne se modifie ni ne se supprime | Base : correction par une écriture inverse. |
| Archive légale | PDF et XML de chaque facture émise gardés avec leur empreinte SHA-256, jamais modifiables. |

Les 19 fichiers SQL qui construisent la base sont listés, dans l'ordre, dans le README (section 2).

## 6. API

Toutes les routes commencent par `/api` et répondent en JSON. Toutes demandent le jeton de connexion, sauf la connexion et l'inscription. Le détail de chaque route (rôles, données envoyées, réponses) est dans le document de la partie 6 (B.6.2).

| Groupe | Contenu |
|---|---|
| `/api/auth` | connexion, inscription (toujours en client) |
| `/api/utilisateurs`, `/api/permissions` | comptes et rôles ; droits du rôle connecté |
| `/api/clients`, `/api/prestations` | fiches clients ; catalogue |
| `/api/devis` | devis, réponse du client, conversion en facture |
| `/api/factures`, `/api/paiements` | factures, notes de crédit, PDF ; paiements reçus |
| `/api/peppol`, `/api/notifications` | envoi PEPPOL et statut ; notifications |
| `/api/achats`, `/api/ecritures` | fournisseurs et factures d'achat ; plan comptable et écritures |
| `/api/comptabilite`, `/api/tva` | journaux, grand livre, balance, bilan, exercices ; état de TVA |

Les quatre derniers groupes forment le module comptable. Il peut être coupé avec `MODULE_COMPTABLE=0` dans `backend/.env` (voir `docs/MODULE-COMPTABLE.md`).

## 7. Sécurité

- Mots de passe enregistrés chiffrés (bcrypt), jamais en clair.
- Requêtes paramétrées : les valeurs envoyées ne sont jamais collées dans le texte SQL (protection contre l'injection SQL).
- Secrets (base, clé du jeton, compte e-mail) dans `backend/.env`, qui n'est jamais envoyé sur GitHub.
- Version en ligne en HTTPS.
- Sauvegarde de la base avec `pg_dump`, restauration avec `pg_restore` (README, section 9).

## 8. Limites connues

- Avenants : la base sait les enregistrer, mais il n'y a pas encore d'écran ni de route pour en créer un.
- La balance par compte d'un exercice ne reprend pas les soldes de l'exercice précédent. Le grand livre, lui, les reprend (correction du 17/12).
