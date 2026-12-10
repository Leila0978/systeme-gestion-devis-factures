-- Tests des règles. À lancer sur omc_test_sc7. Tout est annulé à la fin (ROLLBACK).
BEGIN;
CREATE TEMP TABLE resultat (n SERIAL, test TEXT, attendu TEXT, verdict TEXT, message TEXT);
CREATE FUNCTION pg_temp.refus(p_test TEXT, p_sql TEXT, p_motif TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  BEGIN
    EXECUTE p_sql;
    INSERT INTO resultat(test,attendu,verdict,message) VALUES (p_test,'refus','ECHEC','accepté à tort');
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO resultat(test,attendu,verdict,message)
    VALUES (p_test,'refus', CASE WHEN SQLERRM LIKE p_motif THEN 'OK' ELSE 'ECHEC' END, SQLERRM);
  END;
END $$;
CREATE FUNCTION pg_temp.verifie(p_test TEXT, p_ok BOOLEAN) RETURNS VOID LANGUAGE sql AS
$$ INSERT INTO resultat(test,attendu,verdict) VALUES (p_test,'succès',
   CASE WHEN p_ok THEN 'OK' ELSE 'ECHEC' END) $$;

DO $$
DECLARE u INTEGER := outils_test.compta(); c INTEGER; d INTEGER; e INTEGER; e2 INTEGER; f INTEGER;
        n INTEGER; r INTEGER; a INTEGER; d2 INTEGER;
BEGIN
  SELECT id_client INTO c FROM client WHERE nom = 'SolarPro SRL';

  -- T01 écriture à trois lignes : 100 = 80 + 20
  e := outils_test.brouillon(ARRAY['400','700','451'], ARRAY[100,0,0], ARRAY[0,80,20]);
  UPDATE ecriture SET statut = 'validee' WHERE id_ecriture = e;
  PERFORM pg_temp.verifie('T01 trois lignes équilibrées validées',
    (SELECT statut = 'validee' FROM ecriture WHERE id_ecriture = e));
  -- T02 une seule ligne
  e2 := outils_test.brouillon(ARRAY['400'], ARRAY[100], ARRAY[0]);
  PERFORM pg_temp.refus('T02 une ligne',
    format('UPDATE ecriture SET statut = ''validee'' WHERE id_ecriture = %s', e2), '%au moins deux lignes%');
  -- T03 déséquilibrée
  e2 := outils_test.brouillon(ARRAY['400','700'], ARRAY[100,0], ARRAY[0,80]);
  PERFORM pg_temp.refus('T03 déséquilibrée',
    format('UPDATE ecriture SET statut = ''validee'' WHERE id_ecriture = %s', e2), '%déséquilibrée%');
  -- T04 écriture validée intacte
  PERFORM pg_temp.refus('T04a modifier une écriture validée',
    format('UPDATE ecriture SET libelle = ''x'' WHERE id_ecriture = %s', e), 'RM-4%');
  PERFORM pg_temp.refus('T04b supprimer une ligne validée',
    format('DELETE FROM ligne_ecriture WHERE id_ecriture = %s', e), 'RM-4%');
  -- T05 contre-écriture
  e2 := contre_passer(e, DATE '2026-12-02', 'erreur de saisie', u);
  PERFORM pg_temp.verifie('T05a contre-écriture liée, solde nul par compte',
    (SELECT id_ecriture_corrigee = e FROM ecriture WHERE id_ecriture = e2)
    AND NOT EXISTS (SELECT 1 FROM ligne_ecriture WHERE id_ecriture IN (e, e2)
                    GROUP BY id_compte HAVING SUM(debit) <> SUM(credit)));
  PERFORM pg_temp.refus('T05b contre-passer deux fois',
    format('SELECT contre_passer(%s, DATE ''2026-12-02'', ''bis'', %s)', e, u), '%déjà contre-passée%');
  -- T06 acompte SC-7 : trois lignes
  PERFORM pg_temp.verifie('T06 acompte SC-7 : 1210 = 1000 + 210',
    (SELECT COUNT(*) = 3 AND SUM(debit) = 1210 AND SUM(credit) = 1210
     FROM v_journal_ecritures WHERE numero_facture = 'FACT-2026-0201'));
  -- T07 double comptabilisation (même session)
  SELECT id_facture INTO f FROM facture WHERE numero_facture = 'FACT-2026-0201';
  PERFORM pg_temp.refus('T07 comptabiliser deux fois', format('SELECT comptabiliser_facture(%s,%s)', f, u), 'RM-3%');
  -- T08 période clôturée
  UPDATE periode SET date_cloture = DATE '2027-04-20' WHERE date_debut = DATE '2027-04-01';
  PERFORM pg_temp.refus('T08 écriture en période clôturée',
    format('SELECT fn_nouvelle_ecriture(''OD'', DATE ''2027-05-01'', ''x'', %s)', u), 'RM-2%');
  -- T09 facture émise figée
  PERFORM pg_temp.refus('T09 modifier une facture émise',
    format('UPDATE facture SET montant_ht = 1 WHERE id_facture = %s', f), 'DOC%');
  -- T10 devis accepté conservé
  SELECT id_devis INTO d FROM devis WHERE numero_devis = 'DEV-2026-0007';
  PERFORM pg_temp.refus('T10a modifier le devis accepté',
    format('UPDATE devis SET montant_ttc = 1 WHERE id_devis = %s', d), 'DEV%');
  PERFORM pg_temp.refus('T10b ajouter un poste au devis accepté', format(
    'INSERT INTO ligne_devis (quantite, prix_unitaire, id_devis) VALUES (1, 50, %s)', d), 'DEV%');
  PERFORM pg_temp.verifie('T10c date d''acceptation conservée',
    (SELECT date_acceptation = TIMESTAMP '2026-10-01 10:00' FROM devis WHERE id_devis = d));
  -- T11 devis non accepté
  d2 := outils_test.devis('DEV-TEST-1', c, ARRAY[100.00], ARRAY[21.0]);
  PERFORM pg_temp.refus('T11 facturer un devis non accepté', format(
    'SELECT outils_test.facture(''FACT-TEST-1'', DATE ''2026-12-01'', ''facture'', ''acompte'', %s, %s,
     ARRAY[10.00], ARRAY[21.0])', c, d2), 'RF-4%');
  -- T12 avenant : 3 pièces à 50 €
  INSERT INTO avenant (motif, id_devis, id_utilisateur) VALUES ('3 pièces', d, u) RETURNING id_avenant INTO a;
  INSERT INTO ligne_avenant (intitule, quantite, prix_unitaire, id_avenant, id_taux)
    SELECT 'Pièce', 3, 50, a, id_taux FROM taux_tva WHERE taux = 21 AND regime = 'normal';
  UPDATE avenant SET statut = 'accepte' WHERE id_avenant = a;
  PERFORM pg_temp.verifie('T12a avenant 181,50 TTC, devis inchangé 3025',
    (SELECT montant_ttc = 181.50 FROM v_avenant_totaux WHERE id_avenant = a)
    AND (SELECT montant_ttc = 3025 FROM devis WHERE id_devis = d));
  PERFORM pg_temp.refus('T12b modifier un avenant accepté',
    format('UPDATE avenant SET motif = ''x'' WHERE id_avenant = %s', a), 'AV%');
  -- T13 correction d'une facture envoyée : note de crédit puis remplacement
  f := outils_test.facture('FACT-TEST-2', DATE '2026-12-03', 'facture','solde', c, NULL, ARRAY[100.00], ARRAY[21.0]);
  e := comptabiliser_facture(f, u);
  PERFORM pg_temp.refus('T13a remplacer sans note de crédit', format(
    'SELECT outils_test.facture(''FACT-TEST-3'', DATE ''2026-12-04'', ''facture'', ''solde'', %s, NULL,
     ARRAY[90.00], ARRAY[21.0], NULL, %s)', c, f), 'REMP%');
  n := outils_test.facture('NC-TEST-1', DATE '2026-12-04','note_credit', NULL, c, NULL, ARRAY[100.00], ARRAY[21.0], f);
  e2 := comptabiliser_facture(n, u);
  r := outils_test.facture('FACT-TEST-3', DATE '2026-12-04','facture','solde', c, NULL, ARRAY[90.00], ARRAY[21.0], NULL, f);
  PERFORM pg_temp.verifie('T13b chaîne originale / note / remplacement',
    (SELECT note_credit = 'NC-TEST-1' AND remplacement = 'FACT-TEST-3'
     FROM v_chaine_correction WHERE originale = 'FACT-TEST-2'));
  PERFORM pg_temp.verifie('T13c écriture de la note liée à l''écriture d''origine',
    (SELECT id_ecriture_corrigee = e FROM ecriture WHERE id_ecriture = e2));
  PERFORM pg_temp.refus('T13d seconde note sur une facture déjà annulée', format(
    'SELECT outils_test.facture(''NC-TEST-2'', DATE ''2026-12-04'', ''note_credit'', NULL, %s, NULL,
     ARRAY[10.00], ARRAY[21.0], %s)', c, f), 'RF-5%');
  -- T14 remboursement (SC-8) : écriture de banque à la date du virement
  SELECT id_facture INTO a FROM facture WHERE numero_facture = 'NC-TEST-1';
  e := enregistrer_remboursement(a, DATE '2026-12-09', 100.00, 'VIR-TEST-1', u);
  PERFORM pg_temp.verifie('T14a remboursement 400 D / 550 C, journal BAN, lié à la note',
    (SELECT e1.statut = 'validee' AND j.code = 'BAN' AND e1.id_note_credit_remboursement = a
        AND (SELECT COUNT(*) FROM ligne_ecriture WHERE id_ecriture = e) = 2
     FROM ecriture e1 JOIN journal j USING (id_journal) WHERE e1.id_ecriture = e));
  PERFORM pg_temp.refus('T14b même référence de virement',
    format('SELECT enregistrer_remboursement(%s, DATE ''2026-12-09'', 5, ''VIR-TEST-1'', %s)', a, u), '%uq_ecriture_reference_virement%');
  PERFORM pg_temp.refus('T14c remboursement supérieur au crédit remboursable',
    format('SELECT enregistrer_remboursement(%s, DATE ''2026-12-10'', 1000, ''VIR-TEST-2'', %s)', a, u), 'RB-2%');
  -- T18 (TC-13b) : 400 D 100 / 700 C 80 / 451 C 10 -> écart 10, refusée
  e2 := outils_test.brouillon(ARRAY['400','700','451'], ARRAY[100,0,0], ARRAY[0,80,10]);
  PERFORM pg_temp.refus('T18 TC-13b écart 10',
    format('UPDATE ecriture SET statut = ''validee'' WHERE id_ecriture = %s', e2), '%déséquilibrée (débit 100%, crédit 90%');
  -- T15 achat en double
  INSERT INTO fournisseur (nom) VALUES ('Test') RETURNING id_fournisseur INTO f;
  INSERT INTO facture_achat (numero_fournisseur, date_facture, format_recu, montant_ht, tva_deductible,
    montant_ttc, id_fournisseur) VALUES ('A-1', DATE '2026-12-01','pdf',1,0,1,f);
  PERFORM pg_temp.refus('T15 même fournisseur, même numéro', format(
    'INSERT INTO facture_achat (numero_fournisseur, date_facture, format_recu, montant_ht, tva_deductible,
     montant_ttc, id_fournisseur) VALUES (''A-1'', DATE ''2026-12-01'',''pdf'',1,0,1,%s)', f),
    '%uq_achat_fournisseur_numero%');
  -- T16 dépasser le montant d'un devis accepté
  d2 := outils_test.devis('DEV-TEST-2', c, ARRAY[100.00], ARRAY[21.0], TIMESTAMP '2026-12-01 10:00');
  PERFORM pg_temp.refus('T16 facturer plus que le devis', format(
    'SELECT outils_test.facture(''FACT-TEST-4'', DATE ''2026-12-02'', ''facture'', ''acompte'', %s, %s,
     ARRAY[200.00], ARRAY[21.0])', c, d2), 'RF-1%');
END $$;
SELECT test, attendu, verdict, message FROM resultat ORDER BY n;
SELECT COUNT(*) FILTER (WHERE verdict = 'OK') AS reussis, COUNT(*) AS total FROM resultat;
ROLLBACK;
