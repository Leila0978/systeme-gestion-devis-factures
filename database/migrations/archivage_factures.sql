-- =====================================================================
-- Point 2 (demande du prof) : archivage des factures et notes de crédit
-- ---------------------------------------------------------------------
-- À l'émission, on garde le PDF et le XML UBL EXACTS, avec leur empreinte
-- SHA-256. L'archive ne se modifie et ne se supprime jamais (trigger) :
-- si on change ensuite le nom ou l'adresse du client, l'ancienne facture
-- reste identique à celle qui a été émise.
-- XML : seulement pour un client professionnel (un particulier ne passe
-- pas par PEPPOL) ; sinon xml et xml_sha256 restent vides.
-- Migration additive : elle n'efface rien et peut être relancée.
-- À exécuter après etape5_peppol.sql.
-- =====================================================================
CREATE TABLE IF NOT EXISTS archive_facture (
  id_archive   SERIAL PRIMARY KEY,
  id_facture   INTEGER  NOT NULL UNIQUE REFERENCES facture (id_facture) ON DELETE RESTRICT,
  pdf          BYTEA    NOT NULL,
  pdf_sha256   CHAR(64) NOT NULL,
  xml          TEXT,
  xml_sha256   CHAR(64),
  archive_le   TIMESTAMPTZ NOT NULL DEFAULT now(),
  archive_par  INTEGER REFERENCES utilisateur (id_utilisateur) ON DELETE SET NULL,
  CONSTRAINT ck_archive_xml CHECK ((xml IS NULL) = (xml_sha256 IS NULL))
);

COMMENT ON TABLE archive_facture IS
  'PDF et XML exacts de chaque facture / note de crédit au moment de l''émission, avec empreinte SHA-256 (archivage légal)';

-- Une archive ne se modifie pas et ne se supprime pas
CREATE OR REPLACE FUNCTION fn_archive_facture_figee() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'ARC : une facture archivée ne se modifie pas et ne se supprime pas';
END $$;

DROP TRIGGER IF EXISTS trg_archive_facture_figee ON archive_facture;
CREATE TRIGGER trg_archive_facture_figee BEFORE UPDATE OR DELETE ON archive_facture
  FOR EACH ROW EXECUTE FUNCTION fn_archive_facture_figee();

-- ---------------------------------------------------------------------
-- Contrôle de cohérence base ↔ archive (demande du prof : « si je modifie
-- le montant d'une facture directement dans la base, le logiciel doit le voir »).
-- L'archive garde aussi le numéro et les montants tels qu'ils étaient à
-- l'émission ; v_controle_archives les compare à la facture d'aujourd'hui.
-- ---------------------------------------------------------------------
ALTER TABLE archive_facture ADD COLUMN IF NOT EXISTS numero_facture VARCHAR(50);
ALTER TABLE archive_facture ADD COLUMN IF NOT EXISTS montant_ht     NUMERIC(12,2);
ALTER TABLE archive_facture ADD COLUMN IF NOT EXISTS montant_tva    NUMERIC(12,2);
ALTER TABLE archive_facture ADD COLUMN IF NOT EXISTS montant_ttc    NUMERIC(12,2);

CREATE OR REPLACE VIEW v_controle_archives AS
SELECT a.id_facture,
       a.numero_facture AS numero_archive,
       f.numero_facture AS numero_actuel,
       a.montant_ttc    AS montant_ttc_archive,
       f.montant_ttc    AS montant_ttc_actuel,
       CASE
         WHEN encode(sha256(a.pdf), 'hex') <> a.pdf_sha256 THEN 'archive_alteree'
         WHEN a.montant_ttc IS NULL THEN 'ok'                 -- archive d'avant ce contrôle
         WHEN f.id_facture IS NULL
           OR f.numero_facture IS DISTINCT FROM a.numero_facture
           OR f.montant_ht  IS DISTINCT FROM a.montant_ht
           OR f.montant_tva IS DISTINCT FROM a.montant_tva
           OR f.montant_ttc IS DISTINCT FROM a.montant_ttc THEN 'alerte'
         ELSE 'ok'
       END AS integrite
FROM archive_facture a
LEFT JOIN facture f ON f.id_facture = a.id_facture;
