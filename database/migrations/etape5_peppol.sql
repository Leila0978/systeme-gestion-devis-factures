-- =====================================================================
-- Étape 5 : intégration PEPPOL
--   1. Paramètres du vendeur dans la fiche entreprise (table societe)
--   2. Table des transmissions PEPPOL + règle anti-doublon (TC-06, TC-10)
--   3. Historique des statuts et vue pour l'écran des factures
-- Migration ADDITIVE : n'efface aucune donnée, ne supprime aucune table.
-- Peut être relancée sans erreur (IF NOT EXISTS / CREATE OR REPLACE).
-- À lancer APRÈS database/schema.sql et database/migrations/b1_roles_comptable.sql :
--     psql -d omc_db -f database/migrations/etape5_peppol.sql
-- =====================================================================
BEGIN;

-- ---------------------------------------------------------------------
-- 1. Fiche entreprise = vendeur des factures PEPPOL
--    La table societe est prévue par la partie 2 (nom, numero_entreprise, numero_tva,
--    periodicite_tva). Si elle n'existe pas encore, on la crée avec ces colonnes,
--    puis on ajoute ce dont PEPPOL a besoin (adresse, IBAN…).
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS societe (
    id_societe        SERIAL PRIMARY KEY,
    nom               VARCHAR(200) NOT NULL,
    numero_entreprise VARCHAR(20),
    numero_tva        VARCHAR(20),
    periodicite_tva   VARCHAR(15)
);
ALTER TABLE societe ADD COLUMN IF NOT EXISTS rue              VARCHAR(150);
ALTER TABLE societe ADD COLUMN IF NOT EXISTS code_postal      VARCHAR(10);
ALTER TABLE societe ADD COLUMN IF NOT EXISTS ville            VARCHAR(80);
ALTER TABLE societe ADD COLUMN IF NOT EXISTS pays             CHAR(2) DEFAULT 'BE';
ALTER TABLE societe ADD COLUMN IF NOT EXISTS iban             VARCHAR(34);
ALTER TABLE societe ADD COLUMN IF NOT EXISTS bic              VARCHAR(11);
ALTER TABLE societe ADD COLUMN IF NOT EXISTS email            VARCHAR(150);
ALTER TABLE societe ADD COLUMN IF NOT EXISTS delai_paiement_j SMALLINT DEFAULT 30;
ALTER TABLE societe ADD COLUMN IF NOT EXISTS modifie_le       TIMESTAMPTZ;
ALTER TABLE societe ADD COLUMN IF NOT EXISTS modifie_par      INTEGER;

-- Valeurs FICTIVES de démonstration (point 5 de 6.5), seulement s'il n'y a encore aucune fiche.
-- À modifier par l'écran ou par PUT /api/peppol/vendeur, jamais dans le code (CA-09).
INSERT INTO societe (nom, numero_entreprise, numero_tva, periodicite_tva,
                     rue, code_postal, ville, pays, iban, bic, email, delai_paiement_j)
SELECT 'Anneessens & Co (démo)', '0412345614', 'BE0412345614', 'trimestrielle',
       'Place Anneessens 11', '1000', 'Bruxelles', 'BE', 'BE68539007547034', 'GKCCBEBB',
       'facturation@anneessens-demo.be', 30
WHERE NOT EXISTS (SELECT 1 FROM societe);

-- Si la fiche existait déjà (partie 2), on complète seulement les champs vides.
UPDATE societe SET
    rue         = COALESCE(rue, 'Place Anneessens 11'),
    code_postal = COALESCE(code_postal, '1000'),
    ville       = COALESCE(ville, 'Bruxelles'),
    pays        = COALESCE(pays, 'BE'),
    iban        = COALESCE(iban, 'BE68539007547034'),
    delai_paiement_j = COALESCE(delai_paiement_j, 30)
WHERE id_societe = (SELECT MIN(id_societe) FROM societe);

-- ---------------------------------------------------------------------
-- 2. Transmissions PEPPOL
--    Une ligne par facture transmise. Un renvoi après rejet ou erreur réutilise
--    la même ligne (nb_tentatives + 1) : pas de doublon.
-- ---------------------------------------------------------------------
DO $$ BEGIN
    CREATE TYPE statut_transmission AS ENUM ('en_attente', 'envoye', 'accepte', 'rejete', 'erreur');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS transmission_peppol (
    id_transmission      SERIAL PRIMARY KEY,
    id_facture           INTEGER NOT NULL REFERENCES facture (id_facture) ON DELETE RESTRICT,
    id_message           UUID    NOT NULL DEFAULT gen_random_uuid(),  -- notre identifiant, envoyé à la plateforme
    statut               statut_transmission NOT NULL DEFAULT 'en_attente',
    destinataire         VARCHAR(50) NOT NULL,           -- ex. 0208:0876543270
    reference_plateforme VARCHAR(100),                   -- référence renvoyée par la plateforme
    motif                TEXT,                           -- motif de rejet ou d'erreur
    nb_tentatives        SMALLINT NOT NULL DEFAULT 1 CHECK (nb_tentatives >= 1),
    xml_envoye           TEXT,                           -- preuve : le XML exact transmis
    xml_sha256           CHAR(64),
    reponse_brute        JSONB,                          -- preuve : réponse de la plateforme
    demande_par          INTEGER REFERENCES utilisateur (id_utilisateur) ON DELETE SET NULL,
    cree_le              TIMESTAMPTZ NOT NULL DEFAULT now(),
    envoye_le            TIMESTAMPTZ,
    maj_le               TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT ck_reference_si_accepte CHECK (statut <> 'accepte' OR reference_plateforme IS NOT NULL),
    CONSTRAINT ck_motif_si_echec       CHECK (statut NOT IN ('rejete', 'erreur') OR motif IS NOT NULL)
);

-- Règle anti-doublon (TC-06) et envois simultanés (TC-10) :
-- une seule transmission ACTIVE par facture ; la seconde insertion échoue (23505 → 409).
CREATE UNIQUE INDEX IF NOT EXISTS ux_transmission_active
    ON transmission_peppol (id_facture)
    WHERE statut IN ('en_attente', 'envoye', 'accepte');
CREATE UNIQUE INDEX IF NOT EXISTS ux_transmission_message ON transmission_peppol (id_message);
CREATE INDEX IF NOT EXISTS ix_transmission_statut ON transmission_peppol (statut, maj_le DESC);

-- ---------------------------------------------------------------------
-- 3. Historique des statuts (preuve des essais) et vue pour l'écran
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS transmission_peppol_evenement (
    id_evenement     SERIAL PRIMARY KEY,
    id_transmission  INTEGER NOT NULL REFERENCES transmission_peppol (id_transmission) ON DELETE CASCADE,
    tentative        SMALLINT NOT NULL,
    ancien_statut    statut_transmission,
    nouveau_statut   statut_transmission NOT NULL,
    detail           TEXT,
    le               TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION trg_transmission_maj() RETURNS trigger AS $$
BEGIN
    NEW.maj_le := now();
    RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION trg_transmission_historique() RETURNS trigger AS $$
BEGIN
    IF TG_OP = 'INSERT' OR NEW.statut IS DISTINCT FROM OLD.statut
       OR NEW.nb_tentatives IS DISTINCT FROM OLD.nb_tentatives THEN
        INSERT INTO transmission_peppol_evenement (id_transmission, tentative, ancien_statut, nouveau_statut, detail)
        VALUES (NEW.id_transmission, NEW.nb_tentatives,
                CASE WHEN TG_OP = 'UPDATE' THEN OLD.statut END, NEW.statut, NEW.motif);
    END IF;
    RETURN NULL;
END $$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS transmission_maj ON transmission_peppol;
CREATE TRIGGER transmission_maj
    BEFORE UPDATE ON transmission_peppol
    FOR EACH ROW EXECUTE FUNCTION trg_transmission_maj();

DROP TRIGGER IF EXISTS transmission_historique ON transmission_peppol;
CREATE TRIGGER transmission_historique
    AFTER INSERT OR UPDATE ON transmission_peppol
    FOR EACH ROW EXECUTE FUNCTION trg_transmission_historique();

-- Dernier statut PEPPOL de chaque facture (écran « Factures », CA-16)
CREATE OR REPLACE VIEW v_facture_peppol AS
SELECT f.id_facture, f.numero_facture, c.nom AS client, c.type_client,
       t.id_transmission, t.statut AS statut_peppol, t.reference_plateforme,
       t.nb_tentatives, t.envoye_le, t.motif
FROM facture f
JOIN client c ON c.id_client = f.id_client
LEFT JOIN LATERAL (
    SELECT * FROM transmission_peppol tp
    WHERE tp.id_facture = f.id_facture
    ORDER BY tp.maj_le DESC LIMIT 1
) t ON TRUE;

COMMIT;
