-- Schéma simplifié de la base : 26 tables, écrites comme dans le cours
-- (les colonnes, puis la clé primaire, puis les clés étrangères)
--
-- SERIAL = numéro automatique (COUNTER dans le cours)
-- NOT NULL = champ obligatoire
-- À lancer sur une base vide.
-- Version pour expliquer : les règles de contrôle (CHECK, UNIQUE, DEFAULT)
-- et les index sont dans schema_final.sql.


-- ========== 1. PERSONNES ET ENTREPRISE ==========

CREATE TABLE client
(
    id_client         SERIAL,
    nom               VARCHAR(100) NOT NULL,
    prenom            VARCHAR(100),
    email             VARCHAR(255) NOT NULL,
    telephone         VARCHAR(20),
    adresse           TEXT,
    code_postal       VARCHAR(10),
    ville             VARCHAR(100),
    pays              VARCHAR(100),
    type_client       VARCHAR(20),
    numero_entreprise CHAR(10),
    numero_tva        VARCHAR(50),
    notes             TEXT,
    actif             BOOLEAN,
    date_creation     TIMESTAMP,
    id_utilisateur    INTEGER,
    CONSTRAINT pk_client PRIMARY KEY (id_client)
);

CREATE TABLE utilisateur
(
    id_utilisateur     SERIAL,
    nom                VARCHAR(100) NOT NULL,
    prenom             VARCHAR(100) NOT NULL,
    email              VARCHAR(255) NOT NULL,
    mot_de_passe       VARCHAR(255) NOT NULL,
    role               VARCHAR(20),
    telephone          VARCHAR(20),
    actif              BOOLEAN,
    derniere_connexion TIMESTAMP,
    date_creation      TIMESTAMP,
    id_client          INTEGER,
    CONSTRAINT pk_utilisateur PRIMARY KEY (id_utilisateur),
    CONSTRAINT fk_utilisateur_client FOREIGN KEY (id_client) REFERENCES client(id_client)
);

-- client est créé avant utilisateur : on ajoute ce lien après
ALTER TABLE client ADD CONSTRAINT fk_client_utilisateur
    FOREIGN KEY (id_utilisateur) REFERENCES utilisateur(id_utilisateur);

CREATE TABLE societe
(
    id_societe         SERIAL,
    nom                VARCHAR(150) NOT NULL,
    adresse            VARCHAR(255) NOT NULL,
    rue                VARCHAR(150),
    code_postal        VARCHAR(10) NOT NULL,
    ville              VARCHAR(100) NOT NULL,
    pays               VARCHAR(50) NOT NULL,
    email              VARCHAR(150),
    numero_entreprise  CHAR(10) NOT NULL,
    numero_tva         VARCHAR(14) NOT NULL,
    periodicite_tva    VARCHAR(15) NOT NULL,
    identifiant_peppol VARCHAR(30) NOT NULL,
    iban               VARCHAR(34),
    bic                VARCHAR(11),
    delai_paiement_j   SMALLINT,
    modifie_le         TIMESTAMP,
    modifie_par        INTEGER,
    CONSTRAINT pk_societe PRIMARY KEY (id_societe)
);

CREATE TABLE fournisseur
(
    id_fournisseur    SERIAL,
    nom               VARCHAR(150) NOT NULL,
    adresse           VARCHAR(255),
    email             VARCHAR(150),
    numero_entreprise CHAR(10),
    numero_tva        VARCHAR(14),
    iban              VARCHAR(34),
    actif             BOOLEAN NOT NULL,
    CONSTRAINT pk_fournisseur PRIMARY KEY (id_fournisseur)
);


-- ========== 2. REFERENCES ==========

CREATE TABLE taux_tva
(
    id_taux         SERIAL,
    taux            DECIMAL(5,2) NOT NULL,
    regime          VARCHAR(20) NOT NULL,
    libelle         VARCHAR(100) NOT NULL,
    cas_application TEXT,
    mention_legale  TEXT,
    actif           BOOLEAN NOT NULL,
    CONSTRAINT pk_taux_tva PRIMARY KEY (id_taux)
);

CREATE TABLE prestation_service
(
    id_prestation      SERIAL,
    code_prestation    VARCHAR(50) NOT NULL,
    nom                VARCHAR(200) NOT NULL,
    description        TEXT NOT NULL,
    categorie          VARCHAR(100) NOT NULL,
    sous_categorie     VARCHAR(100),
    unite              VARCHAR(50),
    prix_unitaire      DECIMAL(10,2) NOT NULL,
    tva_applicable     DECIMAL(5,2),
    details_techniques TEXT,
    actif              BOOLEAN,
    date_creation      TIMESTAMP,
    date_modification  TIMESTAMP,
    CONSTRAINT pk_prestation_service PRIMARY KEY (id_prestation)
);


-- ========== 3. DEVIS ET AVENANTS ==========

CREATE TABLE devis
(
    id_devis             SERIAL,
    numero_devis         VARCHAR(50) NOT NULL,
    statut               VARCHAR(50) NOT NULL,
    date_creation        TIMESTAMP,
    date_maj             TIMESTAMP,
    date_validite        DATE NOT NULL,
    date_acceptation     TIMESTAMP,
    taux_tva             DECIMAL(5,2),
    remise               DECIMAL(10,2),
    montant_ht           DECIMAL(10,2),
    montant_tva          DECIMAL(10,2),
    montant_ttc          DECIMAL(10,2),
    conditions_reglement TEXT,
    notes                TEXT,
    id_client            INTEGER NOT NULL,
    id_utilisateur       INTEGER NOT NULL,
    CONSTRAINT pk_devis PRIMARY KEY (id_devis),
    CONSTRAINT fk_devis_client FOREIGN KEY (id_client) REFERENCES client(id_client),
    CONSTRAINT fk_devis_utilisateur FOREIGN KEY (id_utilisateur) REFERENCES utilisateur(id_utilisateur)
);

CREATE TABLE ligne_devis
(
    id_ligne_devis            SERIAL,
    ordre                     INTEGER,
    intitule                  VARCHAR(255) NOT NULL,
    description_personnalisee TEXT,
    classification            VARCHAR(100),
    unite                     VARCHAR(30),
    quantite                  DECIMAL(10,2) NOT NULL,
    prix_unitaire             DECIMAL(10,2) NOT NULL,
    tva                       DECIMAL(5,2),
    total_ligne               DECIMAL(10,2),
    id_devis                  INTEGER NOT NULL,
    id_prestation             INTEGER,
    id_taux                   INTEGER NOT NULL,
    CONSTRAINT pk_ligne_devis PRIMARY KEY (id_ligne_devis),
    CONSTRAINT fk_ligne_devis_devis FOREIGN KEY (id_devis) REFERENCES devis(id_devis),
    CONSTRAINT fk_ligne_devis_prestation FOREIGN KEY (id_prestation) REFERENCES prestation_service(id_prestation),
    CONSTRAINT fk_ligne_devis_taux FOREIGN KEY (id_taux) REFERENCES taux_tva(id_taux)
);

CREATE TABLE avenant
(
    id_avenant       SERIAL,
    numero_avenant   VARCHAR(30),
    motif            TEXT NOT NULL,
    statut           VARCHAR(10) NOT NULL,
    date_creation    TIMESTAMP NOT NULL,
    date_acceptation TIMESTAMP,
    id_devis         INTEGER NOT NULL,
    id_utilisateur   INTEGER NOT NULL,
    CONSTRAINT pk_avenant PRIMARY KEY (id_avenant),
    CONSTRAINT fk_avenant_devis FOREIGN KEY (id_devis) REFERENCES devis(id_devis),
    CONSTRAINT fk_avenant_utilisateur FOREIGN KEY (id_utilisateur) REFERENCES utilisateur(id_utilisateur)
);

CREATE TABLE ligne_avenant
(
    id_ligne_avenant SERIAL,
    intitule         VARCHAR(255) NOT NULL,
    unite            VARCHAR(30),
    quantite         DECIMAL(10,2) NOT NULL,
    prix_unitaire    DECIMAL(10,2) NOT NULL,
    id_avenant       INTEGER NOT NULL,
    id_taux          INTEGER NOT NULL,
    CONSTRAINT pk_ligne_avenant PRIMARY KEY (id_ligne_avenant),
    CONSTRAINT fk_ligne_avenant_avenant FOREIGN KEY (id_avenant) REFERENCES avenant(id_avenant),
    CONSTRAINT fk_ligne_avenant_taux FOREIGN KEY (id_taux) REFERENCES taux_tva(id_taux)
);


-- ========== 4. FACTURES DE VENTE ==========

CREATE TABLE facture
(
    id_facture           SERIAL,
    numero_facture       VARCHAR(50) NOT NULL,
    type_document        VARCHAR(15) NOT NULL,
    type_facture         VARCHAR(15),
    statut_document      VARCHAR(10) NOT NULL,
    statut_paiement      VARCHAR(50),
    date_emission        TIMESTAMP,
    date_echeance        DATE NOT NULL,
    pourcentage          DECIMAL(5,2),
    remise               DECIMAL(10,2),
    montant_ht           DECIMAL(10,2),
    montant_tva          DECIMAL(10,2),
    montant_ttc          DECIMAL(10,2),
    ajustement_tva       DECIMAL(12,2) NOT NULL,
    montant_paye         DECIMAL(10,2),
    montant_restant      DECIMAL(10,2),
    conditions_paiement  TEXT,
    motif                TEXT,
    notes                TEXT,
    version              INTEGER NOT NULL,
    id_client            INTEGER NOT NULL,
    id_devis             INTEGER,
    id_utilisateur       INTEGER NOT NULL,
    id_societe           INTEGER NOT NULL,
    id_facture_corrigee  INTEGER,
    id_facture_remplacee INTEGER,
    CONSTRAINT pk_facture PRIMARY KEY (id_facture),
    CONSTRAINT fk_facture_client FOREIGN KEY (id_client) REFERENCES client(id_client),
    CONSTRAINT fk_facture_devis FOREIGN KEY (id_devis) REFERENCES devis(id_devis),
    CONSTRAINT fk_facture_utilisateur FOREIGN KEY (id_utilisateur) REFERENCES utilisateur(id_utilisateur),
    CONSTRAINT fk_facture_societe FOREIGN KEY (id_societe) REFERENCES societe(id_societe),
    CONSTRAINT fk_facture_facture_corrigee FOREIGN KEY (id_facture_corrigee) REFERENCES facture(id_facture),
    CONSTRAINT fk_facture_facture_remplacee FOREIGN KEY (id_facture_remplacee) REFERENCES facture(id_facture)
);

CREATE TABLE ligne_facture
(
    id_ligne_facture          SERIAL,
    ordre                     INTEGER,
    intitule                  VARCHAR(255) NOT NULL,
    description_personnalisee TEXT,
    classification            VARCHAR(100),
    unite                     VARCHAR(30),
    quantite                  DECIMAL(10,2) NOT NULL,
    prix_unitaire             DECIMAL(10,2) NOT NULL,
    tva                       DECIMAL(5,2),
    total_ligne               DECIMAL(10,2),
    id_facture                INTEGER NOT NULL,
    id_prestation             INTEGER,
    id_taux                   INTEGER NOT NULL,
    CONSTRAINT pk_ligne_facture PRIMARY KEY (id_ligne_facture),
    CONSTRAINT fk_ligne_facture_facture FOREIGN KEY (id_facture) REFERENCES facture(id_facture),
    CONSTRAINT fk_ligne_facture_prestation FOREIGN KEY (id_prestation) REFERENCES prestation_service(id_prestation),
    CONSTRAINT fk_ligne_facture_taux FOREIGN KEY (id_taux) REFERENCES taux_tva(id_taux)
);

-- Copie exacte (PDF et XML) de chaque facture émise, avec son empreinte SHA-256
CREATE TABLE archive_facture
(
    id_archive   SERIAL,
    id_facture   INTEGER NOT NULL,
    pdf          BYTEA NOT NULL,
    pdf_sha256   CHAR(64) NOT NULL,
    xml          TEXT,
    xml_sha256   CHAR(64),
    archive_le   TIMESTAMPTZ NOT NULL,
    archive_par  INTEGER,
    numero_facture VARCHAR(50),
    montant_ht   DECIMAL(12,2),
    montant_tva  DECIMAL(12,2),
    montant_ttc  DECIMAL(12,2),
    CONSTRAINT pk_archive_facture PRIMARY KEY (id_archive),
    CONSTRAINT fk_archive_facture_facture FOREIGN KEY (id_facture) REFERENCES facture(id_facture),
    CONSTRAINT fk_archive_facture_utilisateur FOREIGN KEY (archive_par) REFERENCES utilisateur(id_utilisateur)
);


-- ========== 5. FACTURES D'ACHAT ==========

CREATE TABLE facture_achat
(
    id_facture_achat   SERIAL,
    numero_fournisseur VARCHAR(50) NOT NULL,
    date_facture       DATE NOT NULL,
    date_echeance      DATE,
    format_recu        VARCHAR(10) NOT NULL,
    montant_ht         DECIMAL(12,2) NOT NULL,
    tva_deductible     DECIMAL(12,2) NOT NULL,
    montant_ttc        DECIMAL(12,2) NOT NULL,
    type_document      VARCHAR(12) NOT NULL,
    motif              VARCHAR(255),
    date_creation      TIMESTAMP NOT NULL,
    id_fournisseur     INTEGER NOT NULL,
    id_achat_corrige   INTEGER,
    CONSTRAINT pk_facture_achat PRIMARY KEY (id_facture_achat),
    CONSTRAINT fk_facture_achat_fournisseur FOREIGN KEY (id_fournisseur) REFERENCES fournisseur(id_fournisseur),
    CONSTRAINT fk_facture_achat_corrige FOREIGN KEY (id_achat_corrige) REFERENCES facture_achat(id_facture_achat)
);

CREATE TABLE ligne_facture_achat
(
    id_ligne_facture_achat SERIAL,
    libelle                VARCHAR(255) NOT NULL,
    base_ht                DECIMAL(12,2) NOT NULL,
    pourcentage_deductible DECIMAL(5,2) NOT NULL,
    id_facture_achat       INTEGER NOT NULL,
    id_taux                INTEGER NOT NULL,
    CONSTRAINT pk_ligne_facture_achat PRIMARY KEY (id_ligne_facture_achat),
    CONSTRAINT fk_ligne_facture_achat_facture_achat FOREIGN KEY (id_facture_achat) REFERENCES facture_achat(id_facture_achat),
    CONSTRAINT fk_ligne_facture_achat_taux FOREIGN KEY (id_taux) REFERENCES taux_tva(id_taux)
);


-- ========== 6. COMPTABILITE ==========

CREATE TABLE exercice
(
    id_exercice SERIAL,
    date_debut  DATE NOT NULL,
    date_fin    DATE NOT NULL,
    cloture     BOOLEAN NOT NULL,
    CONSTRAINT pk_exercice PRIMARY KEY (id_exercice)
);

CREATE TABLE periode
(
    id_periode               SERIAL,
    type                     VARCHAR(10) NOT NULL,
    date_debut               DATE NOT NULL,
    date_fin                 DATE NOT NULL,
    date_limite_modification DATE NOT NULL,
    date_cloture             DATE,
    id_exercice              INTEGER NOT NULL,
    CONSTRAINT pk_periode PRIMARY KEY (id_periode),
    CONSTRAINT fk_periode_exercice FOREIGN KEY (id_exercice) REFERENCES exercice(id_exercice)
);

CREATE TABLE journal
(
    id_journal SERIAL,
    code       VARCHAR(3) NOT NULL,
    libelle    VARCHAR(100) NOT NULL,
    actif      BOOLEAN NOT NULL,
    CONSTRAINT pk_journal PRIMARY KEY (id_journal)
);

CREATE TABLE compte_comptable
(
    id_compte SERIAL,
    numero    VARCHAR(10) NOT NULL,
    libelle   VARCHAR(100) NOT NULL,
    classe    SMALLINT NOT NULL,
    type      VARCHAR(10) NOT NULL,
    actif     BOOLEAN NOT NULL,
    CONSTRAINT pk_compte_comptable PRIMARY KEY (id_compte)
);

CREATE TABLE ecriture
(
    id_ecriture                  SERIAL,
    numero                       VARCHAR(20) NOT NULL,
    date_ecriture                DATE NOT NULL,
    libelle                      VARCHAR(255) NOT NULL,
    statut                       VARCHAR(10) NOT NULL,
    date_validation              TIMESTAMP,
    reference_virement           VARCHAR(50),
    id_journal                   INTEGER NOT NULL,
    id_periode                   INTEGER NOT NULL,
    id_utilisateur               INTEGER NOT NULL,
    id_utilisateur_validation    INTEGER,
    id_facture                   INTEGER,
    id_facture_achat             INTEGER,
    id_ecriture_corrigee         INTEGER,
    id_note_credit_remboursement INTEGER,
    CONSTRAINT pk_ecriture PRIMARY KEY (id_ecriture),
    CONSTRAINT fk_ecriture_journal FOREIGN KEY (id_journal) REFERENCES journal(id_journal),
    CONSTRAINT fk_ecriture_periode FOREIGN KEY (id_periode) REFERENCES periode(id_periode),
    CONSTRAINT fk_ecriture_utilisateur FOREIGN KEY (id_utilisateur) REFERENCES utilisateur(id_utilisateur),
    CONSTRAINT fk_ecriture_utilisateur_validation FOREIGN KEY (id_utilisateur_validation) REFERENCES utilisateur(id_utilisateur),
    CONSTRAINT fk_ecriture_facture FOREIGN KEY (id_facture) REFERENCES facture(id_facture),
    CONSTRAINT fk_ecriture_facture_achat FOREIGN KEY (id_facture_achat) REFERENCES facture_achat(id_facture_achat),
    CONSTRAINT fk_ecriture_ecriture_corrigee FOREIGN KEY (id_ecriture_corrigee) REFERENCES ecriture(id_ecriture),
    CONSTRAINT fk_ecriture_note_credit_remboursement FOREIGN KEY (id_note_credit_remboursement) REFERENCES facture(id_facture)
);

CREATE TABLE ligne_ecriture
(
    id_ligne_ecriture SERIAL,
    libelle           VARCHAR(255),
    debit             DECIMAL(12,2) NOT NULL,
    credit            DECIMAL(12,2) NOT NULL,
    id_ecriture       INTEGER NOT NULL,
    id_compte         INTEGER NOT NULL,
    CONSTRAINT pk_ligne_ecriture PRIMARY KEY (id_ligne_ecriture),
    CONSTRAINT fk_ligne_ecriture_ecriture FOREIGN KEY (id_ecriture) REFERENCES ecriture(id_ecriture),
    CONSTRAINT fk_ligne_ecriture_compte FOREIGN KEY (id_compte) REFERENCES compte_comptable(id_compte)
);


-- ========== 7. PAIEMENTS ==========

CREATE TABLE paiement
(
    id_paiement           SERIAL,
    numero_paiement       VARCHAR(50) NOT NULL,
    date_paiement         TIMESTAMP,
    montant               DECIMAL(10,2) NOT NULL,
    mode_paiement         VARCHAR(50) NOT NULL,
    reference_transaction VARCHAR(100),
    notes                 TEXT,
    id_facture            INTEGER NOT NULL,
    id_ecriture           INTEGER,
    id_utilisateur        INTEGER,
    CONSTRAINT pk_paiement PRIMARY KEY (id_paiement),
    CONSTRAINT fk_paiement_facture FOREIGN KEY (id_facture) REFERENCES facture(id_facture),
    CONSTRAINT fk_paiement_ecriture FOREIGN KEY (id_ecriture) REFERENCES ecriture(id_ecriture),
    CONSTRAINT fk_paiement_utilisateur FOREIGN KEY (id_utilisateur) REFERENCES utilisateur(id_utilisateur)
);


-- ========== 8. PEPPOL ==========

CREATE TABLE transmission_peppol
(
    id_transmission      SERIAL,
    id_message           VARCHAR(36) NOT NULL,
    statut               VARCHAR(20) NOT NULL,
    destinataire         VARCHAR(50) NOT NULL,
    reference_plateforme VARCHAR(100),
    motif                TEXT,
    nb_tentatives        SMALLINT NOT NULL,
    xml_envoye           TEXT,
    xml_sha256           CHAR(64),
    reponse_brute        TEXT,
    cree_le              TIMESTAMP NOT NULL,
    envoye_le            TIMESTAMP,
    maj_le               TIMESTAMP NOT NULL,
    id_facture           INTEGER NOT NULL,
    demande_par          INTEGER,
    CONSTRAINT pk_transmission_peppol PRIMARY KEY (id_transmission),
    CONSTRAINT fk_transmission_peppol_facture FOREIGN KEY (id_facture) REFERENCES facture(id_facture),
    CONSTRAINT fk_transmission_peppol_demande_par FOREIGN KEY (demande_par) REFERENCES utilisateur(id_utilisateur)
);

CREATE TABLE transmission_peppol_evenement
(
    id_evenement    SERIAL,
    tentative       SMALLINT NOT NULL,
    ancien_statut   VARCHAR(20),
    nouveau_statut  VARCHAR(20) NOT NULL,
    detail          TEXT,
    le              TIMESTAMP NOT NULL,
    id_transmission INTEGER NOT NULL,
    CONSTRAINT pk_transmission_peppol_evenement PRIMARY KEY (id_evenement),
    CONSTRAINT fk_transmission_peppol_evenement_transmission FOREIGN KEY (id_transmission) REFERENCES transmission_peppol(id_transmission)
);


-- ========== 9. SUIVI ==========

CREATE TABLE notification
(
    id_notification SERIAL,
    type            VARCHAR(50) NOT NULL,
    message         TEXT NOT NULL,
    lu              BOOLEAN,
    date_creation   TIMESTAMP,
    id_utilisateur  INTEGER NOT NULL,
    CONSTRAINT pk_notification PRIMARY KEY (id_notification),
    CONSTRAINT fk_notification_utilisateur FOREIGN KEY (id_utilisateur) REFERENCES utilisateur(id_utilisateur)
);

CREATE TABLE journal_audit
(
    id_audit        SERIAL,
    date_action     TIMESTAMP NOT NULL,
    action          VARCHAR(50) NOT NULL,
    entite          VARCHAR(50) NOT NULL,
    id_entite       INTEGER,
    ancienne_valeur TEXT,
    nouvelle_valeur TEXT,
    id_utilisateur  INTEGER,
    CONSTRAINT pk_journal_audit PRIMARY KEY (id_audit),
    CONSTRAINT fk_journal_audit_utilisateur FOREIGN KEY (id_utilisateur) REFERENCES utilisateur(id_utilisateur)
);
