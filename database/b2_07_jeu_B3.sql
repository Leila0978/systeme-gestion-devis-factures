-- JEU 2 (base omc_test_b3) : jeu trimestriel de la partie 3 (B.3.6). NE PAS mélanger avec SC-7.
BEGIN;
INSERT INTO client (nom, email, type_client, numero_tva, numero_entreprise)
VALUES ('SolarPro SRL','contact@solarpro.example','professionnel','BE0876543270','0876543270');
INSERT INTO client (nom, prenom, email, type_client)
VALUES ('Dupont','Jean','jean.dupont@example.com','particulier');
INSERT INTO fournisseur (nom) VALUES ('Fournisseur matériel (fictif)'),
  ('Particulier vendeur (fictif)'), ('Station carburant (fictif)');
DO $$
DECLARE s INTEGER; j INTEGER; d INTEGER; f INTEGER; f101 INTEGER; u INTEGER := outils_test.compta();
BEGIN
  SELECT id_client INTO s FROM client WHERE nom = 'SolarPro SRL';
  SELECT id_client INTO j FROM client WHERE nom = 'Dupont';
  f := outils_test.facture('FACT-2026-0090', DATE '2026-09-28','facture','solde', s, NULL, ARRAY[1000.00], ARRAY[21.0]);
  PERFORM comptabiliser_facture(f, u);
  f101 := outils_test.facture('FACT-2026-0101', DATE '2026-10-15','facture','solde', s, NULL, ARRAY[2500.00], ARRAY[21.0]);
  PERFORM comptabiliser_facture(f101, u);
  f := outils_test.facture('FACT-2026-0102', DATE '2026-11-10','facture','solde', j, NULL, ARRAY[1000.00,200.00], ARRAY[6.0,21.0]);
  PERFORM comptabiliser_facture(f, u);
  d := outils_test.devis('DEV-2026-0103', s, ARRAY[180.00,1995.00], ARRAY[21.0,0.0], TIMESTAMP '2026-11-20 10:00');
  f := outils_test.facture('FACT-2026-0103', DATE '2026-12-01','facture','acompte', s, d, ARRAY[54.00,598.50], ARRAY[21.0,0.0]);
  PERFORM comptabiliser_facture(f, u);
  -- note de crédit : montants POSITIFS ; elle corrige FACT-2026-0101 (hypothèse)
  f := outils_test.facture('FACT-2026-0104', DATE '2026-12-05','note_credit', NULL, s, NULL, ARRAY[500.00], ARRAY[21.0], f101);
  PERFORM comptabiliser_facture(f, u);
  -- FACT-2026-0105 : émise et VOLONTAIREMENT non comptabilisée (écart de 84 €)
  PERFORM outils_test.facture('FACT-2026-0105', DATE '2026-12-10','facture','solde', s, NULL, ARRAY[400.00], ARRAY[21.0]);
  PERFORM outils_test.facture('FACT-2026-0106', DATE '2026-12-12','facture','solde', s, NULL, ARRAY[900.00], ARRAY[21.0],
                              NULL, NULL, FALSE);   -- reste en brouillon
END $$;
INSERT INTO facture_achat (numero_fournisseur, date_facture, format_recu, montant_ht, tva_deductible, montant_ttc, id_fournisseur)
SELECT v.num, v.d, v.fmt, v.ht, v.ded, v.ttc, f.id_fournisseur
FROM (VALUES ('FV-778', DATE '2026-10-20','pdf',   3000.00, 630.00, 3630.00,'Fournisseur matériel (fictif)'),
             ('OCC-1',  DATE '2026-11-05','papier', 200.00,   0.00,  200.00,'Particulier vendeur (fictif)'),
             ('TK-55',  DATE '2026-12-03','papier', 100.00,  10.50,  121.00,'Station carburant (fictif)'))
     AS v(num, d, fmt, ht, ded, ttc, nom)
INNER JOIN fournisseur f ON f.nom = v.nom;
INSERT INTO ligne_facture_achat (libelle, base_ht, pourcentage_deductible, id_taux, id_facture_achat)
SELECT v.lib, a.montant_ht, v.pct, t.id_taux, a.id_facture_achat
FROM (VALUES ('FV-778','Matériel',100,21), ('OCC-1','Matériel d''occasion',0,0), ('TK-55','Carburant',50,21))
     AS v(num, lib, pct, taux)
INNER JOIN facture_achat a ON a.numero_fournisseur = v.num
INNER JOIN taux_tva t ON t.taux = v.taux AND t.regime = 'normal';
SELECT comptabiliser_achat(id_facture_achat, outils_test.compta()) FROM facture_achat ORDER BY date_facture;
COMMIT;
