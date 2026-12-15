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
