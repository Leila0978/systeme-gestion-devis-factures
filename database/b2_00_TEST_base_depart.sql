-- BASE DE TEST UNIQUEMENT : ne jamais lancer sur la base du projet.
-- Reconstitution des 9 tables de database/schema.sql d'après la partie 1 du livrable 2
-- (fichier original non fourni : types et longueurs sont des hypothèses).
BEGIN;
CREATE TABLE utilisateur (
  id_utilisateur SERIAL,
  nom VARCHAR(100) NOT NULL,
  prenom VARCHAR(100) NOT NULL,
  email VARCHAR(150) NOT NULL UNIQUE,
  mot_de_passe VARCHAR(255) NOT NULL,
  role VARCHAR(20) DEFAULT 'client'
       CHECK (role IN ('admin','client')),   -- comme schema.sql ; b1_roles_comptable.sql passe à 4 rôles
  telephone VARCHAR(30),
  actif BOOLEAN DEFAULT TRUE,
  derniere_connexion TIMESTAMP,
  date_creation TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  id_client INTEGER,
  CONSTRAINT pk_utilisateur PRIMARY KEY (id_utilisateur)
);
CREATE TABLE client (
  id_client SERIAL,
  nom VARCHAR(100) NOT NULL,
  prenom VARCHAR(100),
  email VARCHAR(150) NOT NULL UNIQUE,
  telephone VARCHAR(30),
  adresse VARCHAR(255),
  ville VARCHAR(100),
  code_postal VARCHAR(10),
  pays VARCHAR(50) DEFAULT 'Belgique',
  numero_tva VARCHAR(30),
  type_client VARCHAR(20) DEFAULT 'particulier'
       CHECK (type_client IN ('particulier','professionnel')),
  actif BOOLEAN DEFAULT TRUE,
  notes TEXT,
  id_utilisateur INTEGER REFERENCES utilisateur(id_utilisateur) ON DELETE SET NULL,
  date_creation TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT pk_client PRIMARY KEY (id_client)
);
ALTER TABLE utilisateur ADD FOREIGN KEY (id_client) REFERENCES client(id_client) ON DELETE SET NULL;
CREATE TABLE prestation_service (
  id_prestation SERIAL,
  code_prestation VARCHAR(30) NOT NULL UNIQUE,
  nom VARCHAR(150) NOT NULL,
  description TEXT NOT NULL,
  categorie VARCHAR(100) NOT NULL,
  sous_categorie VARCHAR(100),
  unite VARCHAR(30),
  prix_unitaire DECIMAL(10,2) NOT NULL,
  tva_applicable DECIMAL(5,2) DEFAULT 21,
  details_techniques TEXT,
  actif BOOLEAN DEFAULT TRUE,
  date_creation TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  date_modification TIMESTAMP,
  CONSTRAINT pk_prestation PRIMARY KEY (id_prestation)
);
CREATE TABLE devis (
  id_devis SERIAL,
  numero_devis VARCHAR(30) NOT NULL UNIQUE,
  date_creation TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  date_maj TIMESTAMP,
  date_validite DATE NOT NULL,
  taux_tva DECIMAL(5,2) DEFAULT 21,
  remise DECIMAL(10,2) DEFAULT 0,
  statut VARCHAR(20) NOT NULL DEFAULT 'brouillon'
       CHECK (statut IN ('brouillon','envoye','accepte','refuse','expire')),
  montant_ht DECIMAL(12,2) DEFAULT 0,
  montant_tva DECIMAL(12,2) DEFAULT 0,
  montant_ttc DECIMAL(12,2) DEFAULT 0,
  conditions_reglement TEXT,
  notes TEXT,
  id_client INTEGER NOT NULL REFERENCES client(id_client) ON DELETE CASCADE,
  id_utilisateur INTEGER NOT NULL REFERENCES utilisateur(id_utilisateur) ON DELETE CASCADE,
  CONSTRAINT pk_devis PRIMARY KEY (id_devis)
);
CREATE TABLE ligne_devis (
  id_ligne_devis SERIAL,
  ordre INTEGER,
  quantite DECIMAL(10,2) NOT NULL,
  prix_unitaire DECIMAL(10,2) NOT NULL,
  tva DECIMAL(5,2) DEFAULT 21,
  total_ligne DECIMAL(12,2) GENERATED ALWAYS AS (quantite * prix_unitaire) STORED,
  description_personnalisee TEXT,
  id_devis INTEGER NOT NULL REFERENCES devis(id_devis) ON DELETE CASCADE,
  id_prestation INTEGER NOT NULL REFERENCES prestation_service(id_prestation) ON DELETE RESTRICT,
  CONSTRAINT pk_ligne_devis PRIMARY KEY (id_ligne_devis)
);
CREATE TABLE facture (
  id_facture SERIAL,
  numero_facture VARCHAR(30) NOT NULL UNIQUE,
  date_emission TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  date_echeance DATE NOT NULL,
  statut_paiement VARCHAR(20) DEFAULT 'non_payee'
       CHECK (statut_paiement IN ('non_payee','partielle','payee','en_retard')),
  montant_ht DECIMAL(12,2) DEFAULT 0,
  montant_tva DECIMAL(12,2) DEFAULT 0,
  montant_ttc DECIMAL(12,2) DEFAULT 0,
  montant_paye DECIMAL(12,2) DEFAULT 0,
  montant_restant DECIMAL(12,2) DEFAULT 0,
  remise DECIMAL(10,2) DEFAULT 0,
  conditions_paiement TEXT,
  notes TEXT,
  id_client INTEGER NOT NULL REFERENCES client(id_client) ON DELETE CASCADE,
  id_devis INTEGER REFERENCES devis(id_devis) ON DELETE SET NULL,
  id_utilisateur INTEGER NOT NULL REFERENCES utilisateur(id_utilisateur) ON DELETE CASCADE,
  CONSTRAINT pk_facture PRIMARY KEY (id_facture)
);
CREATE TABLE ligne_facture (
  id_ligne_facture SERIAL,
  ordre INTEGER,
  quantite DECIMAL(10,2) NOT NULL,
  prix_unitaire DECIMAL(10,2) NOT NULL,
  tva DECIMAL(5,2) DEFAULT 21,
  total_ligne DECIMAL(12,2) GENERATED ALWAYS AS (quantite * prix_unitaire) STORED,
  description_personnalisee TEXT,
  id_facture INTEGER NOT NULL REFERENCES facture(id_facture) ON DELETE CASCADE,
  id_prestation INTEGER NOT NULL REFERENCES prestation_service(id_prestation) ON DELETE RESTRICT,
  CONSTRAINT pk_ligne_facture PRIMARY KEY (id_ligne_facture)
);
CREATE TABLE paiement (
  id_paiement SERIAL,
  numero_paiement VARCHAR(30) NOT NULL UNIQUE,
  date_paiement TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  montant DECIMAL(12,2) NOT NULL,
  mode_paiement VARCHAR(20) NOT NULL,
  reference_transaction VARCHAR(100),
  notes TEXT,
  id_facture INTEGER NOT NULL REFERENCES facture(id_facture) ON DELETE CASCADE,
  CONSTRAINT pk_paiement PRIMARY KEY (id_paiement)
);
CREATE TABLE notification (
  id_notification SERIAL,
  type VARCHAR(30) NOT NULL,
  message TEXT NOT NULL,
  lu BOOLEAN DEFAULT FALSE,
  date_creation TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  id_utilisateur INTEGER NOT NULL REFERENCES utilisateur(id_utilisateur) ON DELETE CASCADE,
  CONSTRAINT pk_notification PRIMARY KEY (id_notification)
);
-- Comptes fictifs de test (le mot de passe n'est pas un vrai hachage)
INSERT INTO utilisateur (nom, prenom, email, mot_de_passe, role) VALUES
 ('Admin','Système','admin@omc.be','x','admin');
-- Le compte comptable@omc.be est créé par ref/b1_roles_comptable.sql (à lancer juste après ce script).
COMMIT;
