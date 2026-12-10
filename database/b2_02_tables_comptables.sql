-- Création des tables nouvelles (rien n'est supprimé). Une seule transaction.
BEGIN;
CREATE TABLE societe (
  id_societe SERIAL,
  nom VARCHAR(150) NOT NULL,
  adresse VARCHAR(255) NOT NULL,
  code_postal VARCHAR(10) NOT NULL,
  ville VARCHAR(100) NOT NULL,
  pays VARCHAR(50) NOT NULL DEFAULT 'Belgique',
  numero_entreprise CHAR(10) NOT NULL,
  numero_tva VARCHAR(14) NOT NULL,
  iban VARCHAR(34),
  identifiant_peppol VARCHAR(30) NOT NULL,
  email VARCHAR(150),
  periodicite_tva VARCHAR(15) NOT NULL DEFAULT 'trimestrielle',
  CONSTRAINT pk_societe PRIMARY KEY (id_societe),
  CONSTRAINT ck_societe_periodicite_tva CHECK (periodicite_tva IN ('trimestrielle','mensuelle'))
);
CREATE TABLE taux_tva (
  id_taux SERIAL,
  taux DECIMAL(5,2) NOT NULL,
  regime VARCHAR(20) NOT NULL DEFAULT 'normal',
  libelle VARCHAR(100) NOT NULL,
  cas_application TEXT,
  mention_legale TEXT,
  actif BOOLEAN NOT NULL DEFAULT TRUE,
  CONSTRAINT pk_taux_tva PRIMARY KEY (id_taux),
  CONSTRAINT uq_taux_regime UNIQUE (taux, regime),
  CONSTRAINT ck_taux_positif CHECK (taux >= 0)
);
CREATE TABLE compte_comptable (
  id_compte SERIAL,
  numero VARCHAR(10) NOT NULL,
  libelle VARCHAR(100) NOT NULL,
  classe SMALLINT NOT NULL,
  type VARCHAR(10) NOT NULL,
  actif BOOLEAN NOT NULL DEFAULT TRUE,
  CONSTRAINT pk_compte PRIMARY KEY (id_compte),
  CONSTRAINT uq_compte_numero UNIQUE (numero),
  CONSTRAINT ck_compte_type CHECK (type IN ('actif','passif','charge','produit'))
);
CREATE TABLE journal (
  id_journal SERIAL,
  code VARCHAR(3) NOT NULL,
  libelle VARCHAR(100) NOT NULL,
  actif BOOLEAN NOT NULL DEFAULT TRUE,
  CONSTRAINT pk_journal PRIMARY KEY (id_journal),
  CONSTRAINT uq_journal_code UNIQUE (code),
  CONSTRAINT ck_journal_code CHECK (code IN ('VEN','ACH','OD','BAN'))
);
CREATE TABLE exercice (
  id_exercice SERIAL,
  date_debut DATE NOT NULL,
  date_fin DATE NOT NULL,
  cloture BOOLEAN NOT NULL DEFAULT FALSE,
  CONSTRAINT pk_exercice PRIMARY KEY (id_exercice),
  CONSTRAINT uq_exercice_debut UNIQUE (date_debut),
  CONSTRAINT ck_exercice_dates CHECK (date_fin > date_debut)
);
CREATE TABLE periode (
  id_periode SERIAL,
  type VARCHAR(10) NOT NULL,
  date_debut DATE NOT NULL,
  date_fin DATE NOT NULL,
  date_limite_modification DATE NOT NULL,
  date_cloture DATE,
  id_exercice INTEGER NOT NULL,
  CONSTRAINT pk_periode PRIMARY KEY (id_periode),
  CONSTRAINT uq_periode UNIQUE (type, date_debut),
  CONSTRAINT ck_periode_type CHECK (type IN ('mois','trimestre')),
  CONSTRAINT fk_periode_exercice FOREIGN KEY (id_exercice) REFERENCES exercice(id_exercice)
);
CREATE TABLE fournisseur (
  id_fournisseur SERIAL,
  nom VARCHAR(150) NOT NULL,
  adresse VARCHAR(255),
  email VARCHAR(150),
  numero_entreprise CHAR(10),
  numero_tva VARCHAR(14),
  iban VARCHAR(34),
  actif BOOLEAN NOT NULL DEFAULT TRUE,
  CONSTRAINT pk_fournisseur PRIMARY KEY (id_fournisseur)
);
CREATE TABLE facture_achat (
  id_facture_achat SERIAL,
  numero_fournisseur VARCHAR(50) NOT NULL,
  date_facture DATE NOT NULL,
  date_echeance DATE,
  format_recu VARCHAR(10) NOT NULL,
  montant_ht DECIMAL(12,2) NOT NULL,
  tva_deductible DECIMAL(12,2) NOT NULL,
  montant_ttc DECIMAL(12,2) NOT NULL,
  date_creation TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  id_fournisseur INTEGER NOT NULL,
  CONSTRAINT pk_facture_achat PRIMARY KEY (id_facture_achat),
  CONSTRAINT uq_achat_fournisseur_numero UNIQUE (id_fournisseur, numero_fournisseur),
  CONSTRAINT ck_achat_format CHECK (format_recu IN ('papier','pdf','peppol')),
  CONSTRAINT fk_achat_fournisseur FOREIGN KEY (id_fournisseur) REFERENCES fournisseur(id_fournisseur)
);
CREATE TABLE ligne_facture_achat (
  id_ligne_facture_achat SERIAL,
  libelle VARCHAR(255) NOT NULL,
  base_ht DECIMAL(12,2) NOT NULL,
  pourcentage_deductible DECIMAL(5,2) NOT NULL DEFAULT 100,
  id_taux INTEGER NOT NULL,
  id_facture_achat INTEGER NOT NULL,
  CONSTRAINT pk_ligne_achat PRIMARY KEY (id_ligne_facture_achat),
  CONSTRAINT ck_achat_pct CHECK (pourcentage_deductible BETWEEN 0 AND 100),
  CONSTRAINT fk_ligne_achat_taux FOREIGN KEY (id_taux) REFERENCES taux_tva(id_taux),
  CONSTRAINT fk_ligne_achat_facture FOREIGN KEY (id_facture_achat)
     REFERENCES facture_achat(id_facture_achat) ON DELETE CASCADE
);
CREATE TABLE ecriture (
  id_ecriture SERIAL,
  numero VARCHAR(20) NOT NULL,
  date_ecriture DATE NOT NULL,
  libelle VARCHAR(255) NOT NULL,
  statut VARCHAR(10) NOT NULL DEFAULT 'brouillon',
  date_validation TIMESTAMP,
  id_journal INTEGER NOT NULL,
  id_periode INTEGER NOT NULL,
  id_utilisateur INTEGER NOT NULL,
  id_facture INTEGER,
  id_facture_achat INTEGER,
  id_ecriture_corrigee INTEGER,
  id_note_credit_remboursement INTEGER,   -- A.4.2 : remboursement lié à sa note de crédit
  reference_virement VARCHAR(50),         -- A.4.2 : une référence stable par opération bancaire
  CONSTRAINT pk_ecriture PRIMARY KEY (id_ecriture),
  CONSTRAINT uq_ecriture_numero UNIQUE (numero),
  CONSTRAINT uq_ecriture_facture UNIQUE (id_facture),
  CONSTRAINT uq_ecriture_facture_achat UNIQUE (id_facture_achat),
  CONSTRAINT uq_ecriture_corrigee UNIQUE (id_ecriture_corrigee),
  CONSTRAINT ck_ecriture_statut CHECK (statut IN ('brouillon','validee')),
  CONSTRAINT uq_ecriture_reference_virement UNIQUE (reference_virement),
  CONSTRAINT ck_ecriture_une_piece CHECK ((id_facture IS NOT NULL)::INT + (id_facture_achat IS NOT NULL)::INT
                                         + (id_note_credit_remboursement IS NOT NULL)::INT <= 1),
  CONSTRAINT ck_ecriture_virement CHECK ((id_note_credit_remboursement IS NULL) = (reference_virement IS NULL)),
  CONSTRAINT fk_ecriture_journal FOREIGN KEY (id_journal) REFERENCES journal(id_journal),
  CONSTRAINT fk_ecriture_periode FOREIGN KEY (id_periode) REFERENCES periode(id_periode),
  CONSTRAINT fk_ecriture_utilisateur FOREIGN KEY (id_utilisateur) REFERENCES utilisateur(id_utilisateur),
  CONSTRAINT fk_ecriture_facture FOREIGN KEY (id_facture) REFERENCES facture(id_facture),
  CONSTRAINT fk_ecriture_achat FOREIGN KEY (id_facture_achat) REFERENCES facture_achat(id_facture_achat),
  CONSTRAINT fk_ecriture_corrigee FOREIGN KEY (id_ecriture_corrigee) REFERENCES ecriture(id_ecriture),
  CONSTRAINT fk_ecriture_note_remboursement FOREIGN KEY (id_note_credit_remboursement) REFERENCES facture(id_facture)
);
CREATE TABLE ligne_ecriture (
  id_ligne_ecriture SERIAL,
  debit DECIMAL(12,2) NOT NULL DEFAULT 0,
  credit DECIMAL(12,2) NOT NULL DEFAULT 0,
  libelle VARCHAR(255),
  id_ecriture INTEGER NOT NULL,
  id_compte INTEGER NOT NULL,
  CONSTRAINT pk_ligne_ecriture PRIMARY KEY (id_ligne_ecriture),
  CONSTRAINT ck_ligne_un_seul_sens CHECK ((debit > 0 AND credit = 0) OR (debit = 0 AND credit > 0)),
  CONSTRAINT fk_ligne_ecriture FOREIGN KEY (id_ecriture) REFERENCES ecriture(id_ecriture) ON DELETE CASCADE,
  CONSTRAINT fk_ligne_compte FOREIGN KEY (id_compte) REFERENCES compte_comptable(id_compte)
);
CREATE TABLE transmission_peppol (
  id_transmission SERIAL,
  type_document VARCHAR(15) NOT NULL,
  identifiant_destinataire VARCHAR(30) NOT NULL,
  statut VARCHAR(15) NOT NULL DEFAULT 'en_attente',
  reference_plateforme VARCHAR(100),
  message_erreur TEXT,
  nb_tentatives INTEGER NOT NULL DEFAULT 0,
  date_envoi TIMESTAMP,
  date_statut TIMESTAMP,
  id_facture INTEGER NOT NULL,
  id_utilisateur INTEGER NOT NULL,
  CONSTRAINT pk_transmission PRIMARY KEY (id_transmission),
  CONSTRAINT ck_transmission_statut CHECK (statut IN ('en_attente','envoye','accepte','rejete','erreur')),
  CONSTRAINT fk_transmission_facture FOREIGN KEY (id_facture) REFERENCES facture(id_facture),
  CONSTRAINT fk_transmission_utilisateur FOREIGN KEY (id_utilisateur) REFERENCES utilisateur(id_utilisateur)
);
CREATE UNIQUE INDEX ux_transmission_reussie ON transmission_peppol (id_facture)
  WHERE statut IN ('envoye','accepte');
-- Si B.1 a déjà créé journal_audit, il est conservé tel quel (colonnes à comparer).
CREATE TABLE IF NOT EXISTS journal_audit (
  id_audit SERIAL,
  date_action TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  action VARCHAR(50) NOT NULL,
  entite VARCHAR(50) NOT NULL,
  id_entite INTEGER,
  ancienne_valeur TEXT,
  nouvelle_valeur TEXT,
  id_utilisateur INTEGER REFERENCES utilisateur(id_utilisateur),   -- comme dans b1_roles_comptable.sql
  CONSTRAINT pk_journal_audit PRIMARY KEY (id_audit)
);
-- A.2.2 : avenant au devis (numéro facultatif tant que Q-05 n'est pas tranchée)
CREATE TABLE avenant (
  id_avenant SERIAL,
  numero_avenant VARCHAR(30),
  date_creation TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  motif TEXT NOT NULL,
  statut VARCHAR(10) NOT NULL DEFAULT 'propose',
  date_acceptation TIMESTAMP,
  id_devis INTEGER NOT NULL,
  id_utilisateur INTEGER NOT NULL,
  CONSTRAINT pk_avenant PRIMARY KEY (id_avenant),
  CONSTRAINT uq_avenant_numero UNIQUE (numero_avenant),
  CONSTRAINT ck_avenant_statut CHECK (statut IN ('propose','accepte','refuse')),
  CONSTRAINT fk_avenant_devis FOREIGN KEY (id_devis) REFERENCES devis(id_devis),
  CONSTRAINT fk_avenant_utilisateur FOREIGN KEY (id_utilisateur) REFERENCES utilisateur(id_utilisateur)
);
CREATE TABLE ligne_avenant (
  id_ligne_avenant SERIAL,
  intitule VARCHAR(255) NOT NULL,
  unite VARCHAR(30),
  quantite DECIMAL(10,2) NOT NULL,
  prix_unitaire DECIMAL(10,2) NOT NULL,
  id_avenant INTEGER NOT NULL,
  id_taux INTEGER NOT NULL,
  CONSTRAINT pk_ligne_avenant PRIMARY KEY (id_ligne_avenant),
  CONSTRAINT ck_ligne_avenant CHECK (quantite > 0 AND prix_unitaire >= 0),
  CONSTRAINT fk_ligne_avenant FOREIGN KEY (id_avenant) REFERENCES avenant(id_avenant) ON DELETE CASCADE,
  CONSTRAINT fk_ligne_avenant_taux FOREIGN KEY (id_taux) REFERENCES taux_tva(id_taux)
);
CREATE SEQUENCE seq_numero_ecriture;
COMMIT;
