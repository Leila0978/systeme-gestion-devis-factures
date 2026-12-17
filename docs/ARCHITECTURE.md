# Architecture de l'application Anneessens & Co

*Mis à jour le 17/12/2026.*

L'application gère les devis, les factures et la comptabilité d'une entreprise solaire belge. Elle est organisée en **trois couches** : chacune a un seul rôle et ne parle qu'à sa voisine.

```mermaid
flowchart TD
    N["Navigateur<br/>PC ou téléphone"] --> E["1. Présentation — React<br/>frontend/src"]
    E -- "API REST : JSON + jeton de connexion" --> S["2. Métier — Node.js / Express<br/>backend/src"]
    S -- "SQL, requêtes paramétrées" --> B[("3. Données — PostgreSQL 16<br/>database")]
    S -.-> M["Service e-mail<br/>facture en PDF"]
    S -.-> P["PEPPOL<br/>facture en XML UBL"]
```

| Couche | Technologie | Rôle |
|---|---|---|
| 1. Présentation | React 18, React Router, Axios | Afficher les écrans et envoyer les demandes |
| 2. Métier | Node.js, Express 4, Sequelize, pg | Vérifier les droits, appliquer les règles, créer les PDF et les XML |
| 3. Données | PostgreSQL 16 | Enregistrer, et garantir les règles comptables |

**Pourquoi ce choix :** nous avons gardé les technologies de l'application de départ et ajouté la comptabilité comme un module séparé, sans réécrire la facturation. Le serveur et les écrans sont écrits dans le même langage (JavaScript). L'application n'utilise que ces trois couches et deux services extérieurs (e-mail et PEPPOL) : pas de cache, de file de messages ni de microservices.

## 1. Présentation : `frontend/src`

| Dossier | Contenu |
|---|---|
| `pages/` | Un fichier par écran : Devis, Factures, Achats, Écritures, Comptabilité, État de TVA… |
| `components/` | Éléments communs : menu, mode nuit, plan comptable |
| `permissions/` | Menus et pages affichés selon les droits reçus du serveur |
| `styles/` | Couleurs et mise en page, ordinateur et téléphone |

Cacher un bouton ne suffit pas à protéger une action : le serveur revérifie toujours le droit.

## 2. Métier : `backend/src`

| Dossier | Contenu |
|---|---|
| `routes/` | Les adresses de l'API et le droit exigé par chacune |
| `controllers/` | Le traitement de chaque demande |
| `permissions/` | Jeton, matrice des droits, journal d'audit |
| `modules/comptabilite.js` | L'interrupteur du module comptable |
| `peppol/` | Contrôles, XML UBL, connecteur, plateforme simulée |
| `services/`, `utils/` | Calcul de la TVA, PDF, archivage, messages d'erreur |
| `models/` | Les tables des ventes vues par Sequelize |

**Principales routes** (toutes en JSON ; toutes demandent le jeton, sauf la connexion et l'inscription) :

| Adresse | Sert à |
|---|---|
| `/api/auth` | S'inscrire (toujours en client), se connecter |
| `/api/permissions` | Lire ses droits, gérer les comptes, consulter l'audit |
| `/api/clients`, `/api/devis`, `/api/factures` | Gérer les ventes |
| `/api/paiements` | Consulter les paiements (enregistrement : `POST /api/factures/:id/paiement`) |
| `/api/peppol` | Produire le XML, envoyer, suivre le statut |
| `/api/achats`, `/api/ecritures`, `/api/comptabilite`, `/api/tva` | Module comptable |

Le détail de chaque route (rôles, données envoyées, réponses) est dans le document de la partie 6 (B.6.2).

**Module comptable détachable.** Avec `MODULE_COMPTABLE=0` dans `backend/.env`, les quatre routes comptables ne sont plus montées et leurs menus disparaissent. Les devis, les factures et PEPPOL continuent de fonctionner. Détails : `MODULE-COMPTABLE.md`.

## 3. Données : `database/`

La base contient **26 tables** : ventes, achats, comptabilité, TVA, PEPPOL, archives, utilisateurs et audit. Le détail est dans `mcd/MCD.pdf` et `mld/MLD.pdf`. Elle est construite par 19 fichiers SQL, lancés dans l'ordre du `README.md` (section 2).

Les règles comptables importantes sont dans la base, pour qu'aucun écran ne puisse les contourner :

- **Fonctions SQL :** `comptabiliser_facture`, `comptabiliser_achat`, `enregistrer_paiement`, `creer_exercice`.
- **Déclencheurs (triggers) :** une écriture se valide seulement si débit = crédit ; une écriture validée, un document émis et une archive ne se modifient plus.
- **Vues et fonctions de lecture :** grand livre, balance, bilan à une date, compte de résultats, TVA. Elles ne lisent que les écritures validées.

## 4. Le parcours d'une demande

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

| Étape | Où dans le code |
|---|---|
| La demande arrive sur `/api/devis` | `backend/src/server.js` |
| La route exige le droit « créer » sur les factures | `backend/src/routes/devis.routes.js` |
| Jeton (401), puis rôle dans la matrice (403) | `backend/src/permissions/autoriser.js`, `matrice.js`, `jeton.js` |
| Règle métier (422), puis écriture en base | `backend/src/controllers/devis.controller.js` |
| Règles garanties par la base | `database/b2_05_regles_metier.sql` |

**Le parcours d'une facture :**

1. Le client accepte son devis et l'admin clique sur « Facturer ».
2. Le serveur vérifie le jeton, puis le droit dans la matrice.
3. Dans une seule transaction, il crée la facture, l'émet et crée son écriture. Si une étape échoue, rien n'est enregistré.
4. Juste après, il archive le PDF et le XML avec leur empreinte SHA-256, puis tente l'envoi par e-mail. Un e-mail en échec n'annule pas la facture.
5. Pour un client professionnel, l'admin peut envoyer la facture par PEPPOL.

| Opération | Journal | Débit | Crédit |
|---|---|---|---|
| Facture de vente | VEN | 400 Clients | 700 Ventes, 451 TVA à payer |
| Facture d'acompte | VEN | 400 Clients | 46 Acomptes reçus, 451 TVA à payer |
| Facture d'achat | ACH | 601 Achats, 411 TVA à récupérer | 440 Fournisseurs |
| Paiement d'un client | BAN | 550 Banque | 400 Clients |
| Note de crédit de vente | NCV | 700 Ventes (ou 46), 451 TVA | 400 Clients |
| Note de crédit d'achat | NCA | Écriture inverse de l'achat | Écriture inverse de l'achat |

La facture de solde reprend aussi les acomptes du compte 46. Les opérations diverses, comme un amortissement, passent dans le journal OD.

## 5. Rôles et sécurité

| Rôle | Ce qu'il fait |
|---|---|
| Super-admin | Comptes et rôles, journal d'audit ; lit la comptabilité |
| Admin | Clients, devis, factures, paiements, PEPPOL ; ne voit ni la comptabilité ni l'état de TVA |
| Comptable | Écritures, achats, journaux, grand livre, balance, bilan, TVA ; voit les factures, mais ni les clients ni les devis |
| Client | Ses propres devis et factures ; accepte ou refuse son devis |

| Mesure | Fonctionnement |
|---|---|
| Mots de passe | Hachés avec bcrypt, jamais enregistrés en clair |
| Session | Un jeton JWT qui contient seulement le numéro du compte. Sa durée est réglée par `JWT_EXPIRES_IN` (8 h si rien n'est indiqué). Une fois expiré : 401, il faut se reconnecter |
| Rôles | Le rôle est relu dans la base à chaque demande |
| Droits | Un seul fichier : `backend/src/permissions/matrice.js`. Sans le droit, le serveur répond 403 |
| Données des clients | Un client ne reçoit que ses propres documents |
| Injection SQL | Requêtes paramétrées : les valeurs ne sont jamais collées dans le texte SQL |
| Traçabilité | Journal d'audit pour les actions sensibles |
| Secrets | Dans `backend/.env`, jamais sur GitHub |

## 6. PEPPOL

1. Sept contrôles (C0 à C6) vérifient notamment le vendeur, le client professionnel, son numéro d'entreprise, les montants et le droit d'envoyer.
2. La transmission est enregistrée avant l'envoi. Un index unique empêche d'envoyer deux fois la même facture.
3. Le XML UBL part vers la plateforme, puis le statut et son historique sont gardés.

La plateforme utilisée par défaut est simulée (`npm run peppol:simu`). Le connecteur Peppyrus s'active avec `PEPPOL_FOURNISSEUR=peppyrus` et une clé API.

## 7. Déploiement

- **En local :** trois programmes, l'interface (port 3000), l'API (port 5000) et PEPPOL simulé (port 4000), et une base PostgreSQL. Installation : voir le `README.md`.
- **En ligne :** un seul service Render sert l'interface et l'API ; la base est chez Neon. Chaque push sur `main` redéploie le site, mais ne change pas la base. Détails : `../deploiement/LISEZ-MOI.md`.

## 8. Tests

Neuf suites, **181 tests** (`npm run test:…`, voir le `README.md`), couvrent les droits, la comptabilité, les scénarios complets, l'archivage, la TVA et PEPPOL. Les appels à l'API sont testés avec Jest et Supertest sur une vraie base PostgreSQL ; les essais PEPPOL utilisent `node:test`. Les écrans sont vérifiés à la main.

## 9. Limites connues

- **Avenants :** la base sait les enregistrer, mais il n'y a pas encore d'écran ni de route pour en créer un.
- **Balance :** la balance d'un exercice ne reprend pas les soldes de l'exercice précédent. Le grand livre et le bilan, eux, les reprennent.
- Pas d'écran pour clôturer une période ni pour contre-passer une écriture. La fonction SQL `contre_passer` existe.
- La route `PUT /api/devis/:id` accepte tous les champs envoyés : par un appel direct à l'API, l'admin peut encore changer le statut d'un devis non accepté, y compris le passer à « accepté », normalement réservé au client.
- L'API accepte les demandes de tous les sites (CORS `*`). À restreindre avant une vraie mise en production.
- L'adresse e-mail n'est pas vérifiée à l'inscription.
