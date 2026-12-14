-- Données de référence (tableau 2.7 du livrable 2)
BEGIN;
INSERT INTO taux_tva (taux, regime, libelle) VALUES
 (21,'normal','TVA 21 %'), (12,'normal','TVA 12 %'), (6,'normal','TVA 6 %'), (0,'normal','TVA 0 %');
INSERT INTO taux_tva (taux, regime, libelle, mention_legale) VALUES
 (0,'autoliquidation','Autoliquidation','Autoliquidation (mention à relire)'),
 (0,'exoneration','Exonération','Exonéré de TVA (mention à relire)');
INSERT INTO compte_comptable (numero, libelle, classe, type) VALUES
 ('400','Clients',4,'actif'),
 ('411','TVA à récupérer',4,'actif'),
 ('440','Fournisseurs',4,'passif'),
 ('451','TVA à payer',4,'passif'),
 ('550','Banque',5,'actif'),
 ('601','Achats de fournitures',6,'charge'),
 ('2410','Matériel roulant',2,'actif'),
 ('2419','Amortissements actés sur matériel roulant',2,'actif'),
 ('6302','Dotations aux amortissements',6,'charge'),
 ('610','Services et biens divers',6,'charge'),
 ('700','Ventes',7,'produit');
INSERT INTO journal (code, libelle) VALUES
 ('VEN','Journal des ventes'), ('ACH','Journal des achats'), ('OD','Opérations diverses'),
 ('BAN','Journal de banque');   -- A.4.2 : remboursement (compte 550)
-- Vendeur FICTIF, à remplacer (6.5 point 5)
INSERT INTO societe (nom, adresse, code_postal, ville, numero_entreprise, numero_tva, identifiant_peppol)
VALUES ('Anneessens & Co','Rue de Test 1','1000','Bruxelles','0123456749','BE0123456749','0208:0123456749');
INSERT INTO exercice (date_debut, date_fin) VALUES
 (DATE '2026-01-01', DATE '2026-12-31'), (DATE '2027-01-01', DATE '2027-12-31');
-- 4 trimestres par exercice ; modification jusqu'au 20 du mois suivant (à confirmer)
INSERT INTO periode (type, date_debut, date_fin, date_limite_modification, id_exercice)
SELECT 'trimestre',
       CAST(e.date_debut + make_interval(months => 3*t) AS DATE),
       CAST(e.date_debut + make_interval(months => 3*t+3, days => -1) AS DATE),
       CAST(e.date_debut + make_interval(months => 3*t+3, days => 19) AS DATE),
       e.id_exercice
FROM exercice e, generate_series(0,3) AS t;
COMMIT;
