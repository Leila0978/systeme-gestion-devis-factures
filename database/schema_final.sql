-- =====================================================================
-- Anneessens & Co : devis, factures et module comptable
-- Schéma final de la base (PostgreSQL) : 26 tables
--
--   1. Personnes et entreprise    client, utilisateur, societe, fournisseur
--   2. Références                 taux_tva, prestation_service
--   3. Devis et avenants          devis, ligne_devis, avenant, ligne_avenant
--   4. Factures de vente          facture, ligne_facture, archive_facture
--   5. Factures d'achat           facture_achat, ligne_facture_achat
--   6. Comptabilité               exercice, periode, journal, compte_comptable,
--                                 ecriture, ligne_ecriture
--   7. Paiements                  paiement
--   8. PEPPOL                     transmission_peppol, transmission_peppol_evenement
--   9. Suivi                      notification, journal_audit
--
-- À lancer sur une base VIDE. Ce fichier ne supprime rien.
-- Il contient la structure seulement : ni données, ni vues, ni fonctions.
-- =====================================================================

BEGIN;

-- =====================================================================
-- 1. PERSONNES ET ENTREPRISE
-- =====================================================================

CREATE TABLE client (
    id_client          SERIAL PRIMARY KEY,
    nom                VARCHAR(100) NOT NULL,
    prenom             VARCHAR(100),
    email              VARCHAR(255) NOT NULL UNIQUE,
    telephone          VARCHAR(20),
    adresse            TEXT,
    code_postal        VARCHAR(10),
    ville              VARCHAR(100),
    pays               VARCHAR(100) DEFAULT 'Belgique',
    type_client        VARCHAR(20) DEFAULT 'particulier'
                       CHECK (type_client IN ('particulier', 'professionnel')),
    numero_entreprise  CHAR(10),                -- numéro BCE
    numero_tva         VARCHAR(50),
    notes              TEXT,
    actif              BOOLEAN DEFAULT TRUE,
    date_creation      TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    id_utilisateur     INTEGER,                 -- compte de connexion (clé étrangère ajoutée plus bas)

    -- Numéro BCE : 10 chiffres, les 2 derniers sont un contrôle modulo 97
    CONSTRAINT ck_client_bce CHECK (
        CASE WHEN numero_entreprise IS NULL THEN TRUE
             WHEN numero_entreprise ~ '^[01][0-9]{9}$' THEN
                  97 - MOD(CAST(SUBSTRING(numero_entreprise, 1, 8) AS INTEGER), 97)
                  = CAST(SUBSTRING(numero_entreprise, 9, 2) AS INTEGER)
             ELSE FALSE END)
);

CREATE TABLE utilisateur (
    id_utilisateur      SERIAL PRIMARY KEY,
    nom                 VARCHAR(100) NOT NULL,
    prenom              VARCHAR(100) NOT NULL,
    email               VARCHAR(255) NOT NULL UNIQUE,
    mot_de_passe        VARCHAR(255) NOT NULL,  -- chiffré (bcrypt)
    role                VARCHAR(20) DEFAULT 'client'
                        CHECK (role IN ('super_admin', 'admin', 'comptable', 'client')),
    telephone           VARCHAR(20),
    actif               BOOLEAN DEFAULT TRUE,
    derniere_connexion  TIMESTAMP,
    date_creation       TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    id_client           INTEGER REFERENCES client(id_client) ON DELETE SET NULL
);

-- client et utilisateur se référencent l'un l'autre : ce lien se crée en second
ALTER TABLE client ADD FOREIGN KEY (id_utilisateur)
    REFERENCES utilisateur(id_utilisateur) ON DELETE SET NULL;

-- Notre entreprise (le vendeur sur les factures)
CREATE TABLE societe (
    id_societe          SERIAL PRIMARY KEY,
    nom                 VARCHAR(150) NOT NULL,
    adresse             VARCHAR(255) NOT NULL,
    rue                 VARCHAR(150),           -- adresse utilisée pour PEPPOL
    code_postal         VARCHAR(10) NOT NULL,
    ville               VARCHAR(100) NOT NULL,
    pays                VARCHAR(50) NOT NULL DEFAULT 'Belgique',
    email               VARCHAR(150),
    numero_entreprise   CHAR(10) NOT NULL,
    numero_tva          VARCHAR(14) NOT NULL,
    periodicite_tva     VARCHAR(15) NOT NULL DEFAULT 'trimestrielle'
                        CHECK (periodicite_tva IN ('trimestrielle', 'mensuelle')),
    identifiant_peppol  VARCHAR(30) NOT NULL,
    iban                VARCHAR(34),
    bic                 VARCHAR(11),
    delai_paiement_j    SMALLINT DEFAULT 30,
    modifie_le          TIMESTAMPTZ,
    modifie_par         INTEGER
);

CREATE TABLE fournisseur (
    id_fournisseur     SERIAL PRIMARY KEY,
    nom                VARCHAR(150) NOT NULL,
    adresse            VARCHAR(255),
    email              VARCHAR(150),
    numero_entreprise  CHAR(10),
    numero_tva         VARCHAR(14),
    iban               VARCHAR(34),
    actif              BOOLEAN NOT NULL DEFAULT TRUE
);

-- =====================================================================
-- 2. RÉFÉRENCES
-- =====================================================================

CREATE TABLE taux_tva (
    id_taux          SERIAL PRIMARY KEY,
    taux             DECIMAL(5,2) NOT NULL CHECK (taux >= 0),
    regime           VARCHAR(20) NOT NULL DEFAULT 'normal',  -- normal, autoliquidation, exoneration
    libelle          VARCHAR(100) NOT NULL,
    cas_application  TEXT,
    mention_legale   TEXT,
    actif            BOOLEAN NOT NULL DEFAULT TRUE,
    UNIQUE (taux, regime)
);

-- Catalogue (facultatif : un devis peut être fait sans lui)
CREATE TABLE prestation_service (
    id_prestation       SERIAL PRIMARY KEY,
    code_prestation     VARCHAR(50) NOT NULL UNIQUE,
    nom                 VARCHAR(200) NOT NULL,
    description         TEXT NOT NULL,
    categorie           VARCHAR(100) NOT NULL,
    sous_categorie      VARCHAR(100),
    unite               VARCHAR(50) DEFAULT 'unité',
    prix_unitaire       DECIMAL(10,2) NOT NULL,
    tva_applicable      DECIMAL(5,2) DEFAULT 21.00,
    details_techniques  TEXT,
    actif               BOOLEAN DEFAULT TRUE,
    date_creation       TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    date_modification   TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- =====================================================================
-- 3. DEVIS ET AVENANTS
-- =====================================================================

CREATE TABLE devis (
    id_devis              SERIAL PRIMARY KEY,
    numero_devis          VARCHAR(50) NOT NULL UNIQUE,
    statut                VARCHAR(50) NOT NULL
                          CHECK (statut IN ('brouillon', 'envoye', 'accepte', 'refuse', 'expire')),
    date_creation         TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    date_maj              TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    date_validite         DATE NOT NULL,
    date_acceptation      TIMESTAMP,
    taux_tva              DECIMAL(5,2) DEFAULT 21.00,
    remise                DECIMAL(10,2) DEFAULT 0.00,
    montant_ht            DECIMAL(10,2) DEFAULT 0.00,
    montant_tva           DECIMAL(10,2) DEFAULT 0.00,
    montant_ttc           DECIMAL(10,2) DEFAULT 0.00,
    conditions_reglement  TEXT,
    notes                 TEXT,
    id_client             INTEGER NOT NULL REFERENCES client(id_client) ON DELETE RESTRICT,
    id_utilisateur        INTEGER NOT NULL REFERENCES utilisateur(id_utilisateur) ON DELETE RESTRICT
);

CREATE TABLE ligne_devis (
    id_ligne_devis            SERIAL PRIMARY KEY,
    ordre                     INTEGER DEFAULT 1,
    intitule                  VARCHAR(255) NOT NULL,
    description_personnalisee TEXT,
    classification            VARCHAR(100),
    unite                     VARCHAR(30),
    quantite                  DECIMAL(10,2) NOT NULL,
    prix_unitaire             DECIMAL(10,2) NOT NULL CHECK (prix_unitaire >= 0),
    tva                       DECIMAL(5,2) DEFAULT 21.00,
    total_ligne               DECIMAL(10,2) GENERATED ALWAYS AS (quantite * prix_unitaire) STORED,
    id_devis                  INTEGER NOT NULL REFERENCES devis(id_devis) ON DELETE CASCADE,
    id_prestation             INTEGER REFERENCES prestation_service(id_prestation) ON DELETE RESTRICT,  -- facultatif
    id_taux                   INTEGER NOT NULL REFERENCES taux_tva(id_taux)
);

-- Modification d'un devis déjà accepté
CREATE TABLE avenant (
    id_avenant        SERIAL PRIMARY KEY,
    numero_avenant    VARCHAR(30) UNIQUE,
    motif             TEXT NOT NULL,
    statut            VARCHAR(10) NOT NULL DEFAULT 'propose'
                      CHECK (statut IN ('propose', 'accepte', 'refuse')),
    date_creation     TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    date_acceptation  TIMESTAMP,
    id_devis          INTEGER NOT NULL REFERENCES devis(id_devis),
    id_utilisateur    INTEGER NOT NULL REFERENCES utilisateur(id_utilisateur)
);

CREATE TABLE ligne_avenant (
    id_ligne_avenant  SERIAL PRIMARY KEY,
    intitule          VARCHAR(255) NOT NULL,
    unite             VARCHAR(30),
    quantite          DECIMAL(10,2) NOT NULL,
    prix_unitaire     DECIMAL(10,2) NOT NULL,
    id_avenant        INTEGER NOT NULL REFERENCES avenant(id_avenant) ON DELETE CASCADE,
    id_taux           INTEGER NOT NULL REFERENCES taux_tva(id_taux),
    CHECK (quantite > 0 AND prix_unitaire >= 0)
);

-- =====================================================================
-- 4. FACTURES DE VENTE (factures et notes de crédit dans la même table)
-- =====================================================================

CREATE TABLE facture (
    id_facture            SERIAL PRIMARY KEY,
    numero_facture        VARCHAR(50) NOT NULL UNIQUE,
    type_document         VARCHAR(15) NOT NULL DEFAULT 'facture'
                          CHECK (type_document IN ('facture', 'note_credit')),
    type_facture          VARCHAR(15)
                          CHECK (type_facture IN ('acompte', 'avancement', 'solde')),
    statut_document       VARCHAR(10) NOT NULL DEFAULT 'brouillon'
                          CHECK (statut_document IN ('brouillon', 'emise')),
    statut_paiement       VARCHAR(50) DEFAULT 'non_payee'
                          CHECK (statut_paiement IN ('non_payee', 'partielle', 'payee', 'en_retard')),
    date_emission         TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    date_echeance         DATE NOT NULL,
    pourcentage           DECIMAL(5,2),
    remise                DECIMAL(10,2) DEFAULT 0.00,
    montant_ht            DECIMAL(10,2) DEFAULT 0.00,
    montant_tva           DECIMAL(10,2) DEFAULT 0.00,
    montant_ttc           DECIMAL(10,2) DEFAULT 0.00,
    ajustement_tva        DECIMAL(12,2) NOT NULL DEFAULT 0, -- correction d'un centime de TVA sur la facture de solde
    montant_paye          DECIMAL(10,2) DEFAULT 0.00,
    montant_restant       DECIMAL(10,2) DEFAULT 0.00,
    conditions_paiement   TEXT,
    motif                 TEXT,                 -- obligatoire pour une note de crédit
    notes                 TEXT,
    version               INTEGER NOT NULL DEFAULT 1,
    id_client             INTEGER NOT NULL REFERENCES client(id_client) ON DELETE RESTRICT,
    id_devis              INTEGER REFERENCES devis(id_devis) ON DELETE RESTRICT,
    id_utilisateur        INTEGER NOT NULL REFERENCES utilisateur(id_utilisateur) ON DELETE RESTRICT,
    id_societe            INTEGER NOT NULL REFERENCES societe(id_societe),
    id_facture_corrigee   INTEGER REFERENCES facture(id_facture),         -- note de crédit : facture corrigée
    id_facture_remplacee  INTEGER UNIQUE REFERENCES facture(id_facture),  -- facture qui en remplace une autre

    -- Une facture a un type ; une note de crédit a une facture corrigée et un motif
    CONSTRAINT ck_facture_ou_note_credit CHECK (
        (type_document = 'facture' AND type_facture IS NOT NULL AND id_facture_corrigee IS NULL)
     OR (type_document = 'note_credit' AND type_facture IS NULL AND id_facture_corrigee IS NOT NULL
         AND motif IS NOT NULL AND id_facture_remplacee IS NULL)),
    -- Un acompte ou un avancement porte toujours sur un devis
    CONSTRAINT ck_facture_etape_devis CHECK (
        type_facture NOT IN ('acompte', 'avancement') OR id_devis IS NOT NULL),
    -- Un document ne se corrige pas et ne se remplace pas lui-même
    CONSTRAINT ck_facture_pas_elle_meme CHECK (
        id_facture <> id_facture_corrigee AND id_facture <> id_facture_remplacee)
);

CREATE TABLE ligne_facture (
    id_ligne_facture          SERIAL PRIMARY KEY,
    ordre                     INTEGER DEFAULT 1,
    intitule                  VARCHAR(255) NOT NULL,
    description_personnalisee TEXT,
    classification            VARCHAR(100),
    unite                     VARCHAR(30),
    quantite                  DECIMAL(10,2) NOT NULL,
    prix_unitaire             DECIMAL(10,2) NOT NULL CHECK (prix_unitaire >= 0),
    tva                       DECIMAL(5,2) DEFAULT 21.00,
    total_ligne               DECIMAL(10,2) GENERATED ALWAYS AS (quantite * prix_unitaire) STORED,
    id_facture                INTEGER NOT NULL REFERENCES facture(id_facture) ON DELETE CASCADE,
    id_prestation             INTEGER REFERENCES prestation_service(id_prestation) ON DELETE RESTRICT,  -- facultatif
    id_taux                   INTEGER NOT NULL REFERENCES taux_tva(id_taux)
);

-- Archive légale : copie exacte (PDF et XML) de chaque facture émise, avec empreinte SHA-256.
-- Une seule archive par facture ; elle ne se modifie et ne se supprime jamais (trigger dans
-- migrations/archivage_factures.sql). XML seulement pour un client professionnel.
CREATE TABLE archive_facture (
    id_archive   SERIAL PRIMARY KEY,
    id_facture   INTEGER NOT NULL UNIQUE REFERENCES facture(id_facture) ON DELETE RESTRICT,
    pdf          BYTEA NOT NULL,
    pdf_sha256   CHAR(64) NOT NULL,
    xml          TEXT,
    xml_sha256   CHAR(64),
    archive_le   TIMESTAMPTZ NOT NULL DEFAULT now(),
    archive_par  INTEGER REFERENCES utilisateur(id_utilisateur) ON DELETE SET NULL,
    -- numéro et montants au moment de l'émission : v_controle_archives les compare à la facture actuelle
    numero_facture VARCHAR(50),
    montant_ht   NUMERIC(12,2),
    montant_tva  NUMERIC(12,2),
    montant_ttc  NUMERIC(12,2),
    CONSTRAINT ck_archive_xml CHECK ((xml IS NULL) = (xml_sha256 IS NULL))
);

-- =====================================================================
-- 5. FACTURES D'ACHAT
-- =====================================================================

CREATE TABLE facture_achat (
    id_facture_achat    SERIAL PRIMARY KEY,
    numero_fournisseur  VARCHAR(50) NOT NULL,   -- numéro de facture donné par le fournisseur
    date_facture        DATE NOT NULL,
    date_echeance       DATE,
    format_recu         VARCHAR(10) NOT NULL CHECK (format_recu IN ('papier', 'pdf', 'peppol')),
    montant_ht          DECIMAL(12,2) NOT NULL,
    tva_deductible      DECIMAL(12,2) NOT NULL,
    montant_ttc         DECIMAL(12,2) NOT NULL,
    date_creation       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    id_fournisseur      INTEGER NOT NULL REFERENCES fournisseur(id_fournisseur),
    -- note de crédit d'achat : même table, liée à la facture d'achat corrigée
    type_document       VARCHAR(12) NOT NULL DEFAULT 'facture',
    id_achat_corrige    INTEGER REFERENCES facture_achat(id_facture_achat),
    motif               VARCHAR(255),
    UNIQUE (id_fournisseur, numero_fournisseur), -- pas deux fois la même facture
    CONSTRAINT ck_achat_type_document CHECK (
        (type_document = 'facture' AND id_achat_corrige IS NULL)
        OR (type_document = 'note_credit' AND id_achat_corrige IS NOT NULL))
);

CREATE TABLE ligne_facture_achat (
    id_ligne_facture_achat  SERIAL PRIMARY KEY,
    libelle                 VARCHAR(255) NOT NULL,
    base_ht                 DECIMAL(12,2) NOT NULL,
    pourcentage_deductible  DECIMAL(5,2) NOT NULL DEFAULT 100
                            CHECK (pourcentage_deductible BETWEEN 0 AND 100),
    id_facture_achat        INTEGER NOT NULL REFERENCES facture_achat(id_facture_achat) ON DELETE CASCADE,
    id_taux                 INTEGER NOT NULL REFERENCES taux_tva(id_taux)
);

-- =====================================================================
-- 6. COMPTABILITÉ
-- =====================================================================

CREATE TABLE exercice (
    id_exercice  SERIAL PRIMARY KEY,
    date_debut   DATE NOT NULL UNIQUE,
    date_fin     DATE NOT NULL,
    cloture      BOOLEAN NOT NULL DEFAULT FALSE,
    CHECK (date_fin > date_debut)
);

CREATE TABLE periode (
    id_periode                SERIAL PRIMARY KEY,
    type                      VARCHAR(10) NOT NULL CHECK (type IN ('mois', 'trimestre')),
    date_debut                DATE NOT NULL,
    date_fin                  DATE NOT NULL,
    date_limite_modification  DATE NOT NULL,
    date_cloture              DATE,             -- vide = période ouverte
    id_exercice               INTEGER NOT NULL REFERENCES exercice(id_exercice),
    UNIQUE (type, date_debut)
);

-- VEN ventes, ACH achats, BAN banque, OD opérations diverses,
-- NCV notes de crédit de vente, NCA notes de crédit d'achat
CREATE TABLE journal (
    id_journal  SERIAL PRIMARY KEY,
    code        VARCHAR(3) NOT NULL UNIQUE
                CONSTRAINT ck_journal_code CHECK (code IN ('VEN', 'ACH', 'OD', 'BAN', 'NCV', 'NCA')),
    libelle     VARCHAR(100) NOT NULL,
    actif       BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE compte_comptable (
    id_compte  SERIAL PRIMARY KEY,
    numero     VARCHAR(10) NOT NULL UNIQUE,     -- ex. 400, 451, 700
    libelle    VARCHAR(100) NOT NULL,
    classe     SMALLINT NOT NULL,
    type       VARCHAR(10) NOT NULL CHECK (type IN ('actif', 'passif', 'charge', 'produit')),
    actif      BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE ecriture (
    id_ecriture                   SERIAL PRIMARY KEY,
    numero                        VARCHAR(20) NOT NULL UNIQUE,   -- ex. VEN-2026-000001
    date_ecriture                 DATE NOT NULL,
    libelle                       VARCHAR(255) NOT NULL,
    statut                        VARCHAR(10) NOT NULL DEFAULT 'brouillon'
                                  CHECK (statut IN ('brouillon', 'validee')),
    date_validation               TIMESTAMP,
    reference_virement            VARCHAR(50) UNIQUE,            -- remboursement seulement
    id_journal                    INTEGER NOT NULL REFERENCES journal(id_journal),
    id_periode                    INTEGER NOT NULL REFERENCES periode(id_periode),
    id_utilisateur                INTEGER NOT NULL REFERENCES utilisateur(id_utilisateur),  -- créée par
    id_utilisateur_validation     INTEGER REFERENCES utilisateur(id_utilisateur),           -- validée par
    id_facture                    INTEGER UNIQUE REFERENCES facture(id_facture),
    id_facture_achat              INTEGER UNIQUE REFERENCES facture_achat(id_facture_achat),
    id_ecriture_corrigee          INTEGER UNIQUE REFERENCES ecriture(id_ecriture),          -- contre-écriture
    id_note_credit_remboursement  INTEGER REFERENCES facture(id_facture),

    -- Une écriture a au maximum une pièce : facture, achat ou note de crédit remboursée
    CONSTRAINT ck_ecriture_une_piece CHECK (
        (id_facture IS NOT NULL)::INT + (id_facture_achat IS NOT NULL)::INT
        + (id_note_credit_remboursement IS NOT NULL)::INT <= 1),
    -- Un remboursement a toujours une référence de virement
    CONSTRAINT ck_ecriture_virement CHECK (
        (id_note_credit_remboursement IS NULL) = (reference_virement IS NULL))
);

CREATE TABLE ligne_ecriture (
    id_ligne_ecriture  SERIAL PRIMARY KEY,
    libelle            VARCHAR(255),
    debit              DECIMAL(12,2) NOT NULL DEFAULT 0,
    credit             DECIMAL(12,2) NOT NULL DEFAULT 0,
    id_ecriture        INTEGER NOT NULL REFERENCES ecriture(id_ecriture) ON DELETE CASCADE,
    id_compte          INTEGER NOT NULL REFERENCES compte_comptable(id_compte),
    -- Une ligne est soit au débit, soit au crédit
    CHECK ((debit > 0 AND credit = 0) OR (debit = 0 AND credit > 0))
);

-- =====================================================================
-- 7. PAIEMENTS
-- =====================================================================

CREATE TABLE paiement (
    id_paiement            SERIAL PRIMARY KEY,
    numero_paiement        VARCHAR(50) NOT NULL UNIQUE,
    date_paiement          TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    montant                DECIMAL(10,2) NOT NULL CHECK (montant > 0),
    mode_paiement          VARCHAR(50) NOT NULL DEFAULT 'virement'
                           CHECK (mode_paiement IN ('virement', 'carte', 'especes', 'cheque')),
    reference_transaction  VARCHAR(100),
    notes                  TEXT,
    id_facture             INTEGER NOT NULL REFERENCES facture(id_facture) ON DELETE CASCADE,
    id_ecriture            INTEGER UNIQUE REFERENCES ecriture(id_ecriture),    -- écriture de banque
    id_utilisateur         INTEGER REFERENCES utilisateur(id_utilisateur)      -- qui a confirmé
);

-- =====================================================================
-- 8. PEPPOL
-- =====================================================================

CREATE TYPE statut_transmission AS ENUM ('en_attente', 'envoye', 'accepte', 'rejete', 'erreur');

CREATE TABLE transmission_peppol (
    id_transmission       SERIAL PRIMARY KEY,
    id_message            UUID NOT NULL DEFAULT gen_random_uuid(),
    statut                statut_transmission NOT NULL DEFAULT 'en_attente',
    destinataire          VARCHAR(50) NOT NULL,   -- ex. 0208:0876543270
    reference_plateforme  VARCHAR(100),
    motif                 TEXT,                   -- raison du rejet ou de l'erreur
    nb_tentatives         SMALLINT NOT NULL DEFAULT 1 CHECK (nb_tentatives >= 1),
    xml_envoye            TEXT,
    xml_sha256            CHAR(64),
    reponse_brute         JSONB,
    cree_le               TIMESTAMPTZ NOT NULL DEFAULT now(),
    envoye_le             TIMESTAMPTZ,
    maj_le                TIMESTAMPTZ NOT NULL DEFAULT now(),
    id_facture            INTEGER NOT NULL REFERENCES facture(id_facture) ON DELETE RESTRICT,
    demande_par           INTEGER REFERENCES utilisateur(id_utilisateur) ON DELETE SET NULL,
    CONSTRAINT ck_reference_si_accepte CHECK (statut <> 'accepte' OR reference_plateforme IS NOT NULL),
    CONSTRAINT ck_motif_si_echec CHECK (statut NOT IN ('rejete', 'erreur') OR motif IS NOT NULL)
);

-- Historique des statuts
CREATE TABLE transmission_peppol_evenement (
    id_evenement     SERIAL PRIMARY KEY,
    tentative        SMALLINT NOT NULL,
    ancien_statut    statut_transmission,
    nouveau_statut   statut_transmission NOT NULL,
    detail           TEXT,
    le               TIMESTAMPTZ NOT NULL DEFAULT now(),
    id_transmission  INTEGER NOT NULL REFERENCES transmission_peppol(id_transmission) ON DELETE CASCADE
);

-- =====================================================================
-- 9. SUIVI
-- =====================================================================

CREATE TABLE notification (
    id_notification  SERIAL PRIMARY KEY,
    type             VARCHAR(50) NOT NULL
                     CHECK (type IN ('devis_cree', 'devis_accepte', 'devis_refuse',
                                     'facture_emise', 'paiement_recu', 'rappel_paiement')),
    message          TEXT NOT NULL,
    lu               BOOLEAN DEFAULT FALSE,
    date_creation    TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    id_utilisateur   INTEGER NOT NULL REFERENCES utilisateur(id_utilisateur) ON DELETE CASCADE
);

-- Qui a fait quoi, et quand
CREATE TABLE journal_audit (
    id_audit         SERIAL PRIMARY KEY,
    date_action      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    action           VARCHAR(50) NOT NULL,
    entite           VARCHAR(50) NOT NULL,      -- table concernée
    id_entite        INTEGER,
    ancienne_valeur  TEXT,
    nouvelle_valeur  TEXT,
    id_utilisateur   INTEGER REFERENCES utilisateur(id_utilisateur)
);

-- =====================================================================
-- INDEX
-- =====================================================================

-- Règle PEPPOL : une seule transmission active par facture (pas de double envoi)
CREATE UNIQUE INDEX ux_transmission_active ON transmission_peppol (id_facture)
    WHERE statut IN ('en_attente', 'envoye', 'accepte');
CREATE UNIQUE INDEX ux_transmission_message ON transmission_peppol (id_message);

-- Recherches plus rapides
CREATE INDEX idx_devis_client             ON devis (id_client);
CREATE INDEX idx_devis_statut             ON devis (statut);
CREATE INDEX idx_facture_client           ON facture (id_client);
CREATE INDEX idx_facture_statut           ON facture (statut_paiement);
CREATE INDEX idx_facture_date_emission    ON facture (date_emission);
CREATE INDEX idx_facture_achat_date       ON facture_achat (date_facture);
CREATE INDEX idx_ecriture_date            ON ecriture (date_ecriture);
CREATE INDEX idx_paiement_facture         ON paiement (id_facture);
CREATE INDEX idx_notification_utilisateur ON notification (id_utilisateur);
CREATE INDEX idx_journal_audit_date       ON journal_audit (date_action DESC);
CREATE INDEX ix_transmission_statut       ON transmission_peppol (statut, maj_le DESC);

COMMIT;
