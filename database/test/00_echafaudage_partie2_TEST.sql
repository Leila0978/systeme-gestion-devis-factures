-- =====================================================================
-- ÉCHAFAUDAGE DE TEST — NE PAS EXÉCUTER SUR LA BASE DE L'ÉQUIPE
-- =====================================================================
-- Ce fichier recrée, de façon minimale, les tables que la PARTIE 2 doit
-- livrer (modèle cible du livrable 2, MLD 2.3 et 2.4). Il sert uniquement
-- à tester la partie 3 (état de TVA) en attendant les vrais scripts.
-- Dès que la partie 2 livre ses scripts, ce fichier est remplacé par eux.
-- =====================================================================

BEGIN;

-- Rôles (partie 1 de l'étape 3)
ALTER TABLE utilisateur DROP CONSTRAINT IF EXISTS utilisateur_role_check;
ALTER TABLE utilisateur ADD CONSTRAINT utilisateur_role_check
  CHECK (role IN ('super_admin', 'admin', 'comptable', 'client'));

CREATE TABLE societe (
  id_societe SERIAL PRIMARY KEY,
  nom VARCHAR(200) NOT NULL,
  numero_entreprise VARCHAR(20),
  numero_tva VARCHAR(20),
  periodicite_tva VARCHAR(15)
);

CREATE TABLE taux_tva (
  id_taux SERIAL PRIMARY KEY,
  taux DECIMAL(5,2) NOT NULL UNIQUE,
  regime VARCHAR(30) NOT NULL,
  libelle VARCHAR(100) NOT NULL,
  actif BOOLEAN DEFAULT TRUE
);

-- Facture : colonnes du modèle cible
ALTER TABLE facture ADD COLUMN type_document VARCHAR(15) NOT NULL DEFAULT 'facture'
  CHECK (type_document IN ('facture', 'note_credit'));
ALTER TABLE facture ADD COLUMN statut_document VARCHAR(10) NOT NULL DEFAULT 'brouillon'
  CHECK (statut_document IN ('brouillon', 'emise'));
ALTER TABLE facture ADD COLUMN id_facture_corrigee INTEGER REFERENCES facture(id_facture);
ALTER TABLE ligne_facture ALTER COLUMN id_prestation DROP NOT NULL;
ALTER TABLE ligne_facture ADD COLUMN intitule VARCHAR(200);
ALTER TABLE ligne_facture ADD COLUMN id_taux INTEGER REFERENCES taux_tva(id_taux);

CREATE TABLE fournisseur (
  id_fournisseur SERIAL PRIMARY KEY,
  nom VARCHAR(200) NOT NULL,
  numero_tva VARCHAR(20),
  actif BOOLEAN DEFAULT TRUE
);
CREATE TABLE facture_achat (
  id_facture_achat SERIAL PRIMARY KEY,
  numero_fournisseur VARCHAR(50) NOT NULL,
  date_facture DATE NOT NULL,
  format_recu VARCHAR(10) DEFAULT 'pdf',
  montant_ht DECIMAL(10,2) NOT NULL,
  tva_deductible DECIMAL(10,2) NOT NULL,
  montant_ttc DECIMAL(10,2) NOT NULL,
  id_fournisseur INTEGER NOT NULL REFERENCES fournisseur(id_fournisseur),
  UNIQUE (id_fournisseur, numero_fournisseur)
);
CREATE TABLE ligne_facture_achat (
  id_ligne_facture_achat SERIAL PRIMARY KEY,
  libelle VARCHAR(200) NOT NULL,
  base_ht DECIMAL(10,2) NOT NULL,
  pourcentage_deductible DECIMAL(5,2) NOT NULL DEFAULT 100 CHECK (pourcentage_deductible BETWEEN 0 AND 100),
  id_taux INTEGER NOT NULL REFERENCES taux_tva(id_taux),
  id_facture_achat INTEGER NOT NULL REFERENCES facture_achat(id_facture_achat) ON DELETE CASCADE
);

CREATE TABLE journal (
  id_journal SERIAL PRIMARY KEY,
  code VARCHAR(5) UNIQUE NOT NULL,
  libelle VARCHAR(100) NOT NULL
);
CREATE TABLE compte_comptable (
  id_compte SERIAL PRIMARY KEY,
  numero VARCHAR(10) UNIQUE NOT NULL,
  libelle VARCHAR(150) NOT NULL,
  actif BOOLEAN DEFAULT TRUE
);
CREATE TABLE ecriture (
  id_ecriture SERIAL PRIMARY KEY,
  numero VARCHAR(30) UNIQUE NOT NULL,
  date_ecriture DATE NOT NULL,
  libelle VARCHAR(200),
  statut VARCHAR(10) NOT NULL DEFAULT 'brouillon' CHECK (statut IN ('brouillon', 'validee')),
  id_journal INTEGER NOT NULL REFERENCES journal(id_journal),
  id_facture INTEGER REFERENCES facture(id_facture),
  id_facture_achat INTEGER REFERENCES facture_achat(id_facture_achat),
  id_ecriture_corrigee INTEGER REFERENCES ecriture(id_ecriture)
);
CREATE TABLE ligne_ecriture (
  id_ligne_ecriture SERIAL PRIMARY KEY,
  debit DECIMAL(12,2) NOT NULL DEFAULT 0,
  credit DECIMAL(12,2) NOT NULL DEFAULT 0,
  id_ecriture INTEGER NOT NULL REFERENCES ecriture(id_ecriture) ON DELETE CASCADE,
  id_compte INTEGER NOT NULL REFERENCES compte_comptable(id_compte)
);

COMMIT;
