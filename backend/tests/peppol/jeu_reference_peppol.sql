-- =====================================================================
-- Jeu de référence des essais PEPPOL (étape 5) — BASE DE TEST uniquement.
-- Chargé après database/schema.sql, b1_roles_comptable.sql et etape5_peppol.sql.
-- =====================================================================
BEGIN;

INSERT INTO client (id_client, nom, prenom, email, adresse, ville, code_postal, pays, numero_tva, type_client) VALUES
  (101, 'SolarPro SRL',       NULL,     'compta@solarpro.test',   'Avenue du Soleil 12', 'Ixelles',    '1050', 'Belgique', 'BE0876543270', 'professionnel'),
  (102, 'Martin',             'Sophie', 'sophie.martin@test.be',  'Rue des Lilas 3',     'Anderlecht', '1070', 'Belgique', NULL,           'particulier'),
  (103, 'Mauvaise Clé SA',    NULL,     'info@mauvaisecle.test',  'Rue Fausse 1',        'Liège',      '4000', 'Belgique', 'BE0876543271', 'professionnel'),
  (104, 'Hors Annuaire SPRL', NULL,     'info@horsannuaire.test', 'Quai du Port 8',      'Anvers',     '2000', 'Belgique', 'BE0765432146', 'professionnel');

-- Devis accepté de SolarPro (10 panneaux à 250,00 €, 21 %), utilisé par F13 (facture sans lignes)
INSERT INTO devis (id_devis, numero_devis, date_validite, statut, montant_ht, montant_tva, montant_ttc, id_client, id_utilisateur)
VALUES (101, 'DEV-2026-0101', DATE '2027-01-31', 'accepte', 2500.00, 525.00, 3025.00, 101, 1);
INSERT INTO ligne_devis (ordre, quantite, prix_unitaire, tva, description_personnalisee, id_devis, id_prestation)
VALUES (1, 10, 250.00, 21, 'Panneau solaire 400 Wc posé', 101, 1);

INSERT INTO facture (id_facture, numero_facture, date_emission, date_echeance, montant_ht, montant_tva, montant_ttc, id_client, id_devis, id_utilisateur) VALUES
  (1,  'FACT-2026-0001', '2026-12-10 10:00', '2027-01-09', 2500.00, 525.00, 3025.00, 101, NULL, 1),  -- nominal
  (2,  'FACT-2026-0002', '2026-12-10 10:00', '2027-01-09',  300.00,  48.00,  348.00, 101, NULL, 1),  -- deux taux
  (3,  'FACT-2026-0003', '2026-12-10 10:00', '2027-01-09',  250.00,  52.50,  302.50, 102, NULL, 1),  -- particulier (C1)
  (4,  'FACT-2026-0004', '2026-12-10 10:00', '2027-01-09',  250.00,  52.50,  302.50, 103, NULL, 1),  -- mauvaise clé (C2)
  (5,  'FACT-2026-0005', '2026-12-10 10:00', '2027-01-09',  250.00,  52.50,  302.50, 104, NULL, 1),  -- hors annuaire (C3)
  (6,  'FACT-2026-0006', '2026-12-10 10:00', '2027-01-09', 2500.00, 525.00,    1.00, 101, NULL, 1),  -- TTC altéré (C4)
  (7,  'FACT-2026-0007', '2026-12-10 10:00', '2027-01-09',    0.00,   0.00,    0.00, 101, NULL, 1),  -- vide (C4)
  (8,  'FACT-2026-0008', '2026-12-10 10:00', '2027-01-09',  250.00,  52.50,  302.50, 101, NULL, 1),  -- rejet BR-25
  (9,  'FACT-2026-0009', '2026-12-10 10:00', '2027-01-09',  250.00,  52.50,  302.50, 101, NULL, 1),  -- panne
  (10, 'FACT-2026-0010', '2026-12-10 10:00', '2027-01-09',  250.00,  52.50,  302.50, 101, NULL, 1),  -- envois simultanés
  (11, 'FACT-2026-0011', '2026-12-10 10:00', '2027-01-09',  250.00,  52.50,  302.50, 101, NULL, 1),  -- délai dépassé
  (12, 'FACT-2026-0012', '2026-12-10 10:00', '2027-01-09',  250.00,  52.50,  302.50, 101, NULL, 1),  -- réponse différée
  (13, 'FACT-2026-0013', '2026-12-10 10:00', '2027-01-09', 2500.00, 525.00, 3025.00, 101, 101,  1);  -- sans lignes : reprise du devis
SELECT setval('facture_id_facture_seq', 100);

INSERT INTO ligne_facture (ordre, quantite, prix_unitaire, tva, description_personnalisee, id_facture, id_prestation) VALUES
  (1, 10, 250.00, 21, 'Panneau solaire 400 Wc posé', 1, 1),
  (1,  2,  50.00,  6, 'Isolation toiture',          2, 6),
  (2,  1, 200.00, 21, 'Panneau solaire',            2, 1),
  (1,  1, 250.00, 21, 'Panneau solaire 400 Wc',     3, 1),
  (1,  1, 250.00, 21, 'Panneau solaire 400 Wc',     4, 1),
  (1,  1, 250.00, 21, 'Panneau solaire 400 Wc',     5, 1),
  (1, 10, 250.00, 21, 'Panneau solaire 400 Wc',     6, 1),
  (1,  1, 250.00, 21, 'Panneau solaire 400 Wc',     9, 1),
  (1,  1, 250.00, 21, 'Panneau solaire 400 Wc',    10, 1),
  (1,  1, 250.00, 21, 'Panneau solaire 400 Wc',    11, 1),
  (1,  1, 250.00, 21, 'Panneau solaire 400 Wc',    12, 1);

-- F8 : prestation sans nom utilisable → désignation vide → rejet BR-25 par la plateforme
INSERT INTO prestation_service (id_prestation, code_prestation, nom, description, categorie, prix_unitaire)
VALUES (99, 'TEST-VIDE', ' ', 'Prestation sans nom (essai)', 'Essai', 250.00);
INSERT INTO ligne_facture (ordre, quantite, prix_unitaire, tva, description_personnalisee, id_facture, id_prestation)
VALUES (1, 1, 250.00, 21, ' ', 8, 99);

COMMIT;
