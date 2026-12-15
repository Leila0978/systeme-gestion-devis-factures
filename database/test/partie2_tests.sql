-- =====================================================================
-- partie2_tests.sql — Partie 2 : les tests des règles comptables
-- Sur la base du projet (schema.sql + scripts b2_*), après test/scenario_prof.sql.
-- Chaque test se fait dans une transaction ANNULÉE à la fin (ROLLBACK) :
-- la base reste exactement comme avant. Les tests « doit être REFUSÉ »
-- affichent une erreur : c'est le résultat attendu.
-- Lancer :  psql -d <base> -f database/test/partie2_tests.sql
-- =====================================================================
\set ON_ERROR_STOP off
SELECT id_utilisateur AS comptable FROM utilisateur WHERE email = 'comptable@omc.be' \gset

\echo '--- T01 : écriture 121 = 100 + 21 (3 lignes) : doit être ACCEPTÉE'
BEGIN;
SELECT fn_nouvelle_ecriture('OD', DATE '2026-12-01', 'T01', :comptable) AS e \gset
SELECT fn_ajouter_ligne(:e, '400', 121, 0), fn_ajouter_ligne(:e, '700', 0, 100), fn_ajouter_ligne(:e, '451', 0, 21);
UPDATE ecriture SET statut = 'validee' WHERE id_ecriture = :e;
SELECT numero, statut FROM ecriture WHERE id_ecriture = :e;
ROLLBACK;

\echo '--- T02 : écriture d''une seule ligne : doit être REFUSÉE'
BEGIN;
SELECT fn_nouvelle_ecriture('OD', DATE '2026-12-01', 'T02', :comptable) AS e \gset
SELECT fn_ajouter_ligne(:e, '400', 121, 0);
UPDATE ecriture SET statut = 'validee' WHERE id_ecriture = :e;
ROLLBACK;

\echo '--- T03 : écriture 121 / 120 : doit être REFUSÉE (écart de 1 €)'
BEGIN;
SELECT fn_nouvelle_ecriture('OD', DATE '2026-12-01', 'T03', :comptable) AS e \gset
SELECT fn_ajouter_ligne(:e, '400', 121, 0), fn_ajouter_ligne(:e, '700', 0, 100), fn_ajouter_ligne(:e, '451', 0, 20);
UPDATE ecriture SET statut = 'validee' WHERE id_ecriture = :e;
ROLLBACK;

\echo '--- T04a : modifier une écriture validée : doit être REFUSÉ'
BEGIN; UPDATE ecriture SET libelle = 'modif' WHERE numero = 'VEN-2026-000001'; ROLLBACK;
\echo '--- T04b : supprimer une écriture validée : doit être REFUSÉ'
BEGIN; DELETE FROM ecriture WHERE numero = 'VEN-2026-000001'; ROLLBACK;
\echo '--- T04c : modifier une ligne d''une écriture validée : doit être REFUSÉ'
BEGIN; UPDATE ligne_ecriture SET debit = 120 WHERE id_ecriture = (SELECT id_ecriture FROM ecriture WHERE numero = 'VEN-2026-000001') AND debit > 0; ROLLBACK;

\echo '--- T05 : contre-passation d''une écriture validée : doit RÉUSSIR (le compte 550 revient à 0)'
BEGIN;
SELECT fn_nouvelle_ecriture('OD', DATE '2026-11-10', 'T05 écriture fausse', :comptable) AS e \gset
SELECT fn_ajouter_ligne(:e, '601', 50, 0), fn_ajouter_ligne(:e, '550', 0, 50);
UPDATE ecriture SET statut = 'validee' WHERE id_ecriture = :e;
SELECT contre_passer(:e, DATE '2026-11-12', 'erreur de saisie', :comptable) AS cp \gset
SELECT numero, statut, id_ecriture_corrigee IS NOT NULL AS liee_a_l_originale FROM ecriture WHERE id_ecriture = :cp;
SELECT SUM(ligne_ecriture.debit) - SUM(ligne_ecriture.credit) AS solde_550_sur_les_deux
FROM ligne_ecriture INNER JOIN compte_comptable ON compte_comptable.id_compte = ligne_ecriture.id_compte
WHERE compte_comptable.numero = '550' AND ligne_ecriture.id_ecriture IN (:e, :cp);
ROLLBACK;

\echo '--- T06a : une ligne avec débit ET crédit : doit être REFUSÉE (contrainte CHECK)'
BEGIN;
SELECT fn_nouvelle_ecriture('OD', DATE '2026-12-01', 'T06a', :comptable) AS e \gset
INSERT INTO ligne_ecriture (debit, credit, id_ecriture, id_compte)
VALUES (10, 10, :e, (SELECT id_compte FROM compte_comptable WHERE numero = '400'));
ROLLBACK;
\echo '--- T06b : une ligne sur un compte qui n''existe pas : doit être REFUSÉE'
BEGIN;
SELECT fn_nouvelle_ecriture('OD', DATE '2026-12-01', 'T06b', :comptable) AS e \gset
INSERT INTO ligne_ecriture (debit, credit, id_ecriture, id_compte) VALUES (10, 0, :e, 99999);
ROLLBACK;

\echo '--- T07 : comptabiliser deux fois F-2026-001 : doit être REFUSÉ (une pièce = une écriture)'
BEGIN; SELECT comptabiliser_facture((SELECT id_facture FROM facture WHERE numero_facture = 'F-2026-001'), :comptable); ROLLBACK;

\echo '--- T10 : modifier un devis accepté : doit être REFUSÉ'
BEGIN; UPDATE devis SET montant_ht = 1 WHERE numero_devis = 'DEV-2026-0001'; ROLLBACK;

\echo '--- T12 : avenant de 3 x 50 € accepté : le devis ne change pas, total des avenants = 150.00'
BEGIN;
INSERT INTO avenant (numero_avenant, motif, id_devis, id_utilisateur)
VALUES ('AV-TEST-1', 'Supplément', (SELECT id_devis FROM devis WHERE numero_devis = 'DEV-2026-0001'), :comptable)
RETURNING id_avenant AS av \gset
INSERT INTO ligne_avenant (intitule, quantite, prix_unitaire, id_avenant, id_taux)
VALUES ('Supplément peinture', 3, 50, :av, (SELECT id_taux FROM taux_tva WHERE regime = 'normal' AND taux = 21));
UPDATE avenant SET statut = 'accepte', date_acceptation = CURRENT_TIMESTAMP WHERE id_avenant = :av;
SELECT SUM(ligne_avenant.quantite * ligne_avenant.prix_unitaire) AS total_avenants_htva
FROM avenant INNER JOIN ligne_avenant ON ligne_avenant.id_avenant = avenant.id_avenant
WHERE avenant.id_devis = (SELECT id_devis FROM devis WHERE numero_devis = 'DEV-2026-0001') AND avenant.statut = 'accepte';
SELECT montant_ht AS devis_inchange FROM devis WHERE numero_devis = 'DEV-2026-0001';
ROLLBACK;

\echo '--- T14 : remboursement de 24,20 € lié à la note NC-2026-001 : doit RÉUSSIR (BAN : 400 D / 550 C)'
BEGIN;
SELECT enregistrer_remboursement((SELECT id_facture FROM facture WHERE numero_facture = 'NC-2026-001'),
       DATE '2026-10-20', 24.20, 'VIR-TEST-001', :comptable) AS r \gset
SELECT ecriture.numero, compte_comptable.numero AS compte, ligne_ecriture.debit, ligne_ecriture.credit
FROM ecriture INNER JOIN ligne_ecriture ON ligne_ecriture.id_ecriture = ecriture.id_ecriture
INNER JOIN compte_comptable ON compte_comptable.id_compte = ligne_ecriture.id_compte
WHERE ecriture.id_ecriture = :r;
ROLLBACK;

\echo '--- T08 : l achat de peinture de 242 € est dans le journal ACH (601 D 200 / 411 D 42 / 440 C 242)'
SELECT ecriture.numero, compte_comptable.numero AS compte, ligne_ecriture.debit, ligne_ecriture.credit
FROM ecriture INNER JOIN journal ON journal.id_journal = ecriture.id_journal
INNER JOIN ligne_ecriture ON ligne_ecriture.id_ecriture = ecriture.id_ecriture
INNER JOIN compte_comptable ON compte_comptable.id_compte = ligne_ecriture.id_compte
WHERE journal.code = 'ACH' AND ecriture.date_ecriture = '2026-09-30'
ORDER BY compte_comptable.numero;

\echo '--- T09 : la note de crédit NC-2026-001 est liée à F-2026-001 et son écriture est datée au T4 (05/10/2026)'
SELECT nc.numero_facture AS note, f.numero_facture AS facture_corrigee, ecriture.numero, ecriture.date_ecriture
FROM facture nc INNER JOIN facture f ON f.id_facture = nc.id_facture_corrigee
INNER JOIN ecriture ON ecriture.id_facture = nc.id_facture
WHERE nc.numero_facture = 'NC-2026-001';

\echo '--- T19 : le paiement du 15/01/2027 a son écriture de banque (550 D / 400 C)'
SELECT CAST(paiement.date_paiement AS DATE) AS date_paiement, paiement.montant, ecriture.numero, ecriture.date_ecriture
FROM paiement INNER JOIN ecriture ON ecriture.id_ecriture = paiement.id_ecriture;

\echo '--- T20 : créance clients au 31/12/2026 (attendu 96.80) puis au 31/01/2027 (attendu 0.00)'
SELECT '31/12/2026' AS date_bilan, SUM(ligne_ecriture.debit) - SUM(ligne_ecriture.credit) AS creance
FROM ligne_ecriture INNER JOIN ecriture ON ecriture.id_ecriture = ligne_ecriture.id_ecriture
INNER JOIN compte_comptable ON compte_comptable.id_compte = ligne_ecriture.id_compte
WHERE compte_comptable.numero = '400' AND ecriture.statut = 'validee' AND ecriture.date_ecriture <= '2026-12-31'
UNION ALL
SELECT '31/01/2027', SUM(ligne_ecriture.debit) - SUM(ligne_ecriture.credit)
FROM ligne_ecriture INNER JOIN ecriture ON ecriture.id_ecriture = ligne_ecriture.id_ecriture
INNER JOIN compte_comptable ON compte_comptable.id_compte = ligne_ecriture.id_compte
WHERE compte_comptable.numero = '400' AND ecriture.statut = 'validee' AND ecriture.date_ecriture <= '2027-01-31';

\echo '--- T21 : amortissement de 4 000 € (OD : 6302 D / 2419 C) : doit être ACCEPTÉ'
BEGIN;
SELECT fn_nouvelle_ecriture('OD', DATE '2026-12-31', 'Amortissement camionnette 20 000 / 5 ans', :comptable) AS e \gset
SELECT fn_ajouter_ligne(:e, '6302', 4000, 0), fn_ajouter_ligne(:e, '2419', 0, 4000);
UPDATE ecriture SET statut = 'validee' WHERE id_ecriture = :e;
SELECT numero, statut FROM ecriture WHERE id_ecriture = :e;
ROLLBACK;

\echo '--- T22 : TVA par trimestre (attendu T3 2026 = -21.00 ; T4 2026 = -4.20 ; T1 2027 = 168.00)'
SELECT periode.date_debut AS trimestre, SUM(ligne_ecriture.credit) - SUM(ligne_ecriture.debit) AS tva_a_payer
FROM ligne_ecriture INNER JOIN ecriture ON ecriture.id_ecriture = ligne_ecriture.id_ecriture
INNER JOIN compte_comptable ON compte_comptable.id_compte = ligne_ecriture.id_compte
INNER JOIN periode ON periode.id_periode = ecriture.id_periode
WHERE compte_comptable.numero IN ('451', '411') AND ecriture.statut = 'validee'
GROUP BY periode.date_debut ORDER BY periode.date_debut;

\echo '--- T23 : balance, total débit = total crédit'
SELECT SUM(ligne_ecriture.debit) AS total_debit, SUM(ligne_ecriture.credit) AS total_credit
FROM ligne_ecriture INNER JOIN ecriture ON ecriture.id_ecriture = ligne_ecriture.id_ecriture
WHERE ecriture.statut = 'validee';

\echo '--- T25 : jean.dupont@example.com existe une seule fois (attendu 1 et 1)'
SELECT (SELECT COUNT(*) FROM utilisateur WHERE email = 'jean.dupont@example.com') AS utilisateur,
       (SELECT COUNT(*) FROM client WHERE email = 'jean.dupont@example.com') AS client;

\echo '--- T26 : écriture dans un trimestre clôturé : doit être REFUSÉE'
BEGIN;
UPDATE periode SET date_cloture = DATE '2026-04-20' WHERE type = 'trimestre' AND date_debut = DATE '2026-01-01';
SELECT fn_nouvelle_ecriture('OD', DATE '2026-02-01', 'T26', :comptable);
ROLLBACK;
