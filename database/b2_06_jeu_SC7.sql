-- JEU 1 (base omc_test_sc7) : SC-7 SolarPro. Dates de jour et numéros fictifs.
BEGIN;
INSERT INTO client (nom, email, type_client, numero_tva, numero_entreprise)
VALUES ('SolarPro SRL','contact@solarpro.example','professionnel','BE0876543270','0876543270');
DO $$
DECLARE c INTEGER; d INTEGER; f INTEGER;
BEGIN
  SELECT id_client INTO c FROM client WHERE nom = 'SolarPro SRL';
  d := outils_test.devis('DEV-2026-0007', c, ARRAY[2500.00], ARRAY[21.0], TIMESTAMP '2026-10-01 10:00');
  f := outils_test.facture('FACT-2026-0201', DATE '2026-10-15', 'facture','acompte', c, d, ARRAY[1000.00], ARRAY[21.0]);
  PERFORM comptabiliser_facture(f, outils_test.compta());
  f := outils_test.facture('FACT-2026-0202', DATE '2026-11-15', 'facture','avancement', c, d, ARRAY[500.00], ARRAY[21.0]);
  PERFORM comptabiliser_facture(f, outils_test.compta());
  f := outils_test.facture('FACT-2027-0001', DATE '2027-01-15', 'facture','solde', c, d, ARRAY[1000.00], ARRAY[21.0]);
  PERFORM comptabiliser_facture(f, outils_test.compta());
END $$;
COMMIT;
-- Attendu : FACT-2026-0201 = 400 D 1210 / 700 C 1000 / 451 C 210
SELECT numero_facture, compte, debit, credit FROM v_journal_ecritures ORDER BY numero, compte;
-- Attendu : T4 2026 = 315,00 ; T1 2027 = 210,00
SELECT to_char(date_ecriture,'YYYY "T"Q') AS trimestre, SUM(credit - debit) AS tva_451
FROM v_journal_ecritures WHERE compte = '451' AND statut = 'validee' GROUP BY 1 ORDER BY 1;
