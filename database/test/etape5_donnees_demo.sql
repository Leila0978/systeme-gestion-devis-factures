-- =====================================================================
-- Étape 5 — Données de démonstration pour les essais PEPPOL depuis l'écran
-- AJOUTE des clients et des factures de démonstration (préfixe FACT-DEMO-) :
-- ne supprime et ne modifie rien. Peut être relancé sans créer de doublon.
-- Lancer :  psql -U postgres -d omc_db -f database/test/etape5_donnees_demo.sql
-- =====================================================================
BEGIN;

INSERT INTO client (nom, prenom, email, adresse, ville, code_postal, pays, numero_tva, type_client) VALUES
  ('SolarPro SRL',       NULL,     'compta@solarpro.demo',   'Avenue du Soleil 12', 'Ixelles',    '1050', 'Belgique', 'BE0876543270', 'professionnel'),
  ('Martin',             'Sophie', 'sophie.martin@demo.be',  'Rue des Lilas 3',     'Anderlecht', '1070', 'Belgique', NULL,           'particulier'),
  ('Mauvaise Clé SA',    NULL,     'info@mauvaisecle.demo',  'Rue Fausse 1',        'Liège',      '4000', 'Belgique', 'BE0876543271', 'professionnel'),
  ('Hors Annuaire SPRL', NULL,     'info@horsannuaire.demo', 'Quai du Port 8',      'Anvers',     '2000', 'Belgique', 'BE0765432146', 'professionnel')
ON CONFLICT (email) DO NOTHING;

-- Factures (émises par le compte admin@omc.be)
INSERT INTO facture (numero_facture, date_emission, date_echeance, montant_ht, montant_tva, montant_ttc, id_client, id_utilisateur)
SELECT v.numero, TIMESTAMP '2026-12-10 10:00', DATE '2027-01-09', v.ht, v.tva, v.ttc,
       (SELECT id_client FROM client WHERE email = v.email),
       (SELECT id_utilisateur FROM utilisateur WHERE email = 'admin@omc.be')
FROM (VALUES
  ('FACT-DEMO-0001', 2500.00, 525.00, 3025.00, 'compta@solarpro.demo'),    -- R3/R4 : envoi nominal puis renvoi refusé
  ('FACT-DEMO-0002',  300.00,  48.00,  348.00, 'compta@solarpro.demo'),    -- R2 : deux taux (6 % et 21 %)
  ('FACT-DEMO-0003',  250.00,  52.50,  302.50, 'sophie.martin@demo.be'),   -- C1 : particulier
  ('FACT-DEMO-0004',  250.00,  52.50,  302.50, 'info@mauvaisecle.demo'),   -- C2 : n° de TVA à mauvaise clé
  ('FACT-DEMO-0005',  250.00,  52.50,  302.50, 'info@horsannuaire.demo'),  -- C3 : absent de l'annuaire
  ('FACT-DEMO-0006', 2500.00, 525.00,    1.00, 'compta@solarpro.demo'),    -- C4 : TTC incohérent
  ('FACT-DEMO-0007',  250.00,  52.50,  302.50, 'compta@solarpro.demo')     -- R6 : plateforme en panne puis renvoi
) AS v(numero, ht, tva, ttc, email)
ON CONFLICT (numero_facture) DO NOTHING;

-- Lignes de facture (seulement pour les factures de démonstration qui n'en ont pas encore)
INSERT INTO ligne_facture (ordre, quantite, prix_unitaire, tva, description_personnalisee, id_facture, id_prestation)
SELECT v.ordre, v.q, v.pu, v.tx, v.lib, f.id_facture, (SELECT id_prestation FROM prestation_service WHERE code_prestation = v.code)
FROM (VALUES
  ('FACT-DEMO-0001', 1, 10,  250.00, 21, 'Panneau solaire 400 Wc posé', 'ELEC-001'),
  ('FACT-DEMO-0002', 1,  2,   50.00,  6, 'Isolation toiture',           'ISOL-001'),
  ('FACT-DEMO-0002', 2,  1,  200.00, 21, 'Panneau solaire',             'ELEC-001'),
  ('FACT-DEMO-0003', 1,  1,  250.00, 21, 'Panneau solaire 400 Wc',      'ELEC-001'),
  ('FACT-DEMO-0004', 1,  1,  250.00, 21, 'Panneau solaire 400 Wc',      'ELEC-001'),
  ('FACT-DEMO-0005', 1,  1,  250.00, 21, 'Panneau solaire 400 Wc',      'ELEC-001'),
  ('FACT-DEMO-0006', 1, 10,  250.00, 21, 'Panneau solaire 400 Wc',      'ELEC-001'),
  ('FACT-DEMO-0007', 1,  1,  250.00, 21, 'Panneau solaire 400 Wc',      'ELEC-001')
) AS v(numero, ordre, q, pu, tx, lib, code)
JOIN facture f ON f.numero_facture = v.numero
WHERE NOT EXISTS (SELECT 1 FROM ligne_facture lf WHERE lf.id_facture = f.id_facture AND lf.ordre = v.ordre);

COMMIT;

SELECT f.numero_facture, c.nom AS client, c.type_client, c.numero_tva, f.montant_ttc,
       (SELECT COUNT(*) FROM ligne_facture lf WHERE lf.id_facture = f.id_facture) AS lignes
FROM facture f JOIN client c USING (id_client)
WHERE f.numero_facture LIKE 'FACT-DEMO-%' ORDER BY f.numero_facture;
