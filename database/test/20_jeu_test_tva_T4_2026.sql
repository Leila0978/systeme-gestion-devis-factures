-- =====================================================================
-- JEU DE DONNÉES DE TEST — État de TVA du 4e trimestre 2026 (partie 3)
-- Base de TEST uniquement. Mot de passe des comptes de test : Test1234!
-- =====================================================================
-- Résultat attendu pour T4 2026 (voir le document de la partie 3) :
--   TVA due 617,34 €  (21 % : 557,34 € ; 6 % : 60,00 € ; 0 % : 0,00 €)
--   TVA déductible 640,50 €  -> solde 23,16 € À RÉCUPÉRER
--   Concordance : ÉCART de 84,00 € (FACT-2026-0105 émise sans écriture)
-- =====================================================================

BEGIN;

INSERT INTO societe (nom, numero_entreprise, numero_tva, periodicite_tva)
VALUES ('OMC Anneessens & Co (démo)', '0123456789', 'BE0123456789', 'trimestrielle');

INSERT INTO taux_tva (taux, regime, libelle) VALUES
  (21, 'normal', 'Taux normal'), (12, 'intermediaire', 'Taux intermédiaire'),
  (6, 'reduit', 'Taux réduit (rénovation de logement de plus de 10 ans)'), (0, 'zero', 'Taux zéro / exonéré');

INSERT INTO journal (code, libelle) VALUES ('VEN', 'Ventes'), ('ACH', 'Achats'), ('OD', 'Opérations diverses');
INSERT INTO compte_comptable (numero, libelle) VALUES
  ('400000', 'Clients'), ('411000', 'TVA à récupérer'), ('440000', 'Fournisseurs'),
  ('451000', 'TVA à payer'), ('550000', 'Banque'), ('604000', 'Achats de marchandises'), ('700000', 'Ventes');

INSERT INTO utilisateur (nom, prenom, email, mot_de_passe, role, actif) VALUES
  ('Compta', 'Claire', 'comptable.test@omc.be', '$2a$10$n2RHbFf5O5AiQl8nuGqFdOHD6ba04yNOkTf2kMEjboMkMeq.XCA7.', 'comptable', TRUE),
  ('Admin', 'Alex', 'admin.test@omc.be', '$2a$10$n2RHbFf5O5AiQl8nuGqFdOHD6ba04yNOkTf2kMEjboMkMeq.XCA7.', 'admin', TRUE),
  ('Client', 'Camille', 'client.test@omc.be', '$2a$10$n2RHbFf5O5AiQl8nuGqFdOHD6ba04yNOkTf2kMEjboMkMeq.XCA7.', 'client', TRUE);

INSERT INTO client (nom, prenom, email, type_client, numero_tva) VALUES
  ('SolarPro SRL', NULL, 'compta@solarpro.test', 'professionnel', 'BE0876543270'),
  ('Martin', 'Sophie', 'sophie.martin@test.be', 'particulier', NULL);

-- Raccourcis
CREATE TEMP TABLE r AS SELECT
  (SELECT id_utilisateur FROM utilisateur WHERE email = 'admin.test@omc.be') AS adm,
  (SELECT id_client FROM client WHERE email = 'compta@solarpro.test') AS solar,
  (SELECT id_client FROM client WHERE email = 'sophie.martin@test.be') AS martin,
  (SELECT id_taux FROM taux_tva WHERE taux = 21) AS t21,
  (SELECT id_taux FROM taux_tva WHERE taux = 6)  AS t6,
  (SELECT id_taux FROM taux_tva WHERE taux = 0)  AS t0;

-- ---------------- Factures de vente ----------------
INSERT INTO facture (numero_facture, date_emission, date_echeance, montant_ht, montant_tva, montant_ttc, id_client, id_utilisateur, type_document, statut_document)
SELECT v.numero, v.d, v.ech, v.ht, v.tva, v.ttc, r.solar, r.adm, v.typ, v.st FROM (VALUES
  ('FACT-2026-0090', TIMESTAMP '2026-09-28 10:00', DATE '2026-10-28', 1000.00, 210.00, 1210.00, 'facture',     'emise'),     -- T3 : hors période
  ('FACT-2026-0101', TIMESTAMP '2026-10-15 10:00', DATE '2026-11-14', 2500.00, 525.00, 3025.00, 'facture',     'emise'),
  ('FACT-2026-0102', TIMESTAMP '2026-11-10 10:00', DATE '2026-12-10', 1200.00, 102.00, 1302.00, 'facture',     'emise'),
  ('FACT-2026-0103', TIMESTAMP '2026-12-01 10:00', DATE '2026-12-31',  652.50,  11.34,  663.84, 'facture',     'emise'),     -- acompte 30 % (exemple du professeur)
  ('FACT-2026-0104', TIMESTAMP '2026-12-05 10:00', DATE '2026-12-05',  500.00, 105.00,  605.00, 'note_credit', 'emise'),     -- note de crédit sur FACT-2026-0101
  ('FACT-2026-0105', TIMESTAMP '2026-12-10 10:00', DATE '2027-01-09',  400.00,  84.00,  484.00, 'facture',     'emise'),     -- PAS encore comptabilisée
  ('FACT-2026-0106', TIMESTAMP '2026-12-12 10:00', DATE '2027-01-11',  900.00, 189.00, 1089.00, 'facture',     'brouillon')  -- brouillon : ignorée
) AS v(numero, d, ech, ht, tva, ttc, typ, st), r
WHERE TRUE;
UPDATE facture SET id_client = (SELECT martin FROM r) WHERE numero_facture = 'FACT-2026-0102';
UPDATE facture SET id_facture_corrigee = (SELECT id_facture FROM facture WHERE numero_facture = 'FACT-2026-0101') WHERE numero_facture = 'FACT-2026-0104';

INSERT INTO ligne_facture (quantite, prix_unitaire, tva, intitule, id_taux, id_facture)
SELECT q, pu, tx, lib, (SELECT id_taux FROM taux_tva WHERE taux = tx), (SELECT id_facture FROM facture WHERE numero_facture = num)
FROM (VALUES
  ('FACT-2026-0090',  1, 1000.00, 21, 'Maintenance annuelle'),
  ('FACT-2026-0101', 10,  250.00, 21, 'Panneau solaire 400 Wc posé'),
  ('FACT-2026-0102',  1, 1000.00,  6, 'Rénovation installation (logement de plus de 10 ans)'),
  ('FACT-2026-0102',  1,  200.00, 21, 'Câblage complémentaire'),
  ('FACT-2026-0103',  1,   54.00, 21, 'Acompte 30 % — matériel (180,00 € à 21 %)'),
  ('FACT-2026-0103',  1,  598.50,  0, 'Acompte 30 % — postes à 0 % (1 995,00 €)'),
  ('FACT-2026-0104',  2,  250.00, 21, 'Correction : 2 panneaux facturés en trop'),
  ('FACT-2026-0105',  1,  400.00, 21, 'Déplacement et mise en service'),
  ('FACT-2026-0106',  1,  900.00, 21, 'Onduleur (brouillon)')
) AS v(num, q, pu, tx, lib);

-- ---------------- Factures d'achat ----------------
INSERT INTO fournisseur (nom, numero_tva) VALUES
  ('Matériel Solaire Démo SRL', 'BE0999888777'), ('Particulier — vente d''occasion', NULL), ('Station-service Démo', 'BE0555444333');
INSERT INTO facture_achat (numero_fournisseur, date_facture, montant_ht, tva_deductible, montant_ttc, id_fournisseur)
SELECT num, d, ht, ded, ttc, (SELECT id_fournisseur FROM fournisseur WHERE nom = f) FROM (VALUES
  ('FV-778', DATE '2026-10-20', 3000.00, 630.00, 3630.00, 'Matériel Solaire Démo SRL'),
  ('OCC-1',  DATE '2026-11-05',  200.00,   0.00,  200.00, 'Particulier — vente d''occasion'),
  ('TK-55',  DATE '2026-12-03',  100.00,  10.50,  121.00, 'Station-service Démo')
) AS v(num, d, ht, ded, ttc, f);
INSERT INTO ligne_facture_achat (libelle, base_ht, pourcentage_deductible, id_taux, id_facture_achat)
SELECT lib, b, p, (SELECT id_taux FROM taux_tva WHERE taux = tx), (SELECT id_facture_achat FROM facture_achat WHERE numero_fournisseur = num) FROM (VALUES
  ('FV-778', '20 panneaux à 150,00 €', 3000.00, 100, 21),
  ('OCC-1',  'Échelle d''occasion (particulier, sans TVA)', 200.00, 100, 0),
  ('TK-55',  'Carburant camionnette (TVA déductible à 50 %)', 100.00, 50, 21)
) AS v(num, lib, b, p, tx);

-- ---------------- Écritures (validées) ----------------
CREATE TEMP TABLE ecr (num TEXT, d DATE, jnl TEXT, doc TEXT, achat TEXT, compte TEXT, debit NUMERIC, credit NUMERIC);
INSERT INTO ecr VALUES
  ('VEN-2026-0090', '2026-09-28', 'VEN', 'FACT-2026-0090', NULL, '400000', 1210.00, 0), ('VEN-2026-0090', '2026-09-28', 'VEN', 'FACT-2026-0090', NULL, '700000', 0, 1000.00), ('VEN-2026-0090', '2026-09-28', 'VEN', 'FACT-2026-0090', NULL, '451000', 0, 210.00),
  ('VEN-2026-0101', '2026-10-15', 'VEN', 'FACT-2026-0101', NULL, '400000', 3025.00, 0), ('VEN-2026-0101', '2026-10-15', 'VEN', 'FACT-2026-0101', NULL, '700000', 0, 2500.00), ('VEN-2026-0101', '2026-10-15', 'VEN', 'FACT-2026-0101', NULL, '451000', 0, 525.00),
  ('VEN-2026-0102', '2026-11-10', 'VEN', 'FACT-2026-0102', NULL, '400000', 1302.00, 0), ('VEN-2026-0102', '2026-11-10', 'VEN', 'FACT-2026-0102', NULL, '700000', 0, 1200.00), ('VEN-2026-0102', '2026-11-10', 'VEN', 'FACT-2026-0102', NULL, '451000', 0, 102.00),
  ('VEN-2026-0103', '2026-12-01', 'VEN', 'FACT-2026-0103', NULL, '400000', 663.84, 0), ('VEN-2026-0103', '2026-12-01', 'VEN', 'FACT-2026-0103', NULL, '700000', 0, 652.50), ('VEN-2026-0103', '2026-12-01', 'VEN', 'FACT-2026-0103', NULL, '451000', 0, 11.34),
  ('VEN-2026-0104', '2026-12-05', 'VEN', 'FACT-2026-0104', NULL, '700000', 500.00, 0), ('VEN-2026-0104', '2026-12-05', 'VEN', 'FACT-2026-0104', NULL, '451000', 105.00, 0), ('VEN-2026-0104', '2026-12-05', 'VEN', 'FACT-2026-0104', NULL, '400000', 0, 605.00),
  ('ACH-2026-0001', '2026-10-20', 'ACH', NULL, 'FV-778', '604000', 3000.00, 0), ('ACH-2026-0001', '2026-10-20', 'ACH', NULL, 'FV-778', '411000', 630.00, 0), ('ACH-2026-0001', '2026-10-20', 'ACH', NULL, 'FV-778', '440000', 0, 3630.00),
  ('ACH-2026-0002', '2026-11-05', 'ACH', NULL, 'OCC-1', '604000', 200.00, 0), ('ACH-2026-0002', '2026-11-05', 'ACH', NULL, 'OCC-1', '440000', 0, 200.00),
  ('ACH-2026-0003', '2026-12-03', 'ACH', NULL, 'TK-55', '604000', 110.50, 0), ('ACH-2026-0003', '2026-12-03', 'ACH', NULL, 'TK-55', '411000', 10.50, 0), ('ACH-2026-0003', '2026-12-03', 'ACH', NULL, 'TK-55', '440000', 0, 121.00);

INSERT INTO ecriture (numero, date_ecriture, libelle, statut, id_journal, id_facture, id_facture_achat)
SELECT DISTINCT e.num, e.d, COALESCE(e.doc, e.achat), 'validee', j.id_journal,
       (SELECT id_facture FROM facture WHERE numero_facture = e.doc),
       (SELECT id_facture_achat FROM facture_achat WHERE numero_fournisseur = e.achat)
FROM ecr e JOIN journal j ON j.code = e.jnl;
INSERT INTO ligne_ecriture (debit, credit, id_ecriture, id_compte)
SELECT e.debit, e.credit, (SELECT id_ecriture FROM ecriture WHERE numero = e.num), (SELECT id_compte FROM compte_comptable WHERE numero = e.compte)
FROM ecr e;

COMMIT;
