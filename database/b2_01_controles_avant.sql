-- LECTURE SEULE. À lancer sur une COPIE de la base du projet avant les scripts 02 à 05.
-- H1 : les tables comptables ne doivent pas déjà exister (sauf journal_audit, créé par B.1).
SELECT table_name AS table_deja_presente
FROM information_schema.tables
WHERE table_schema = 'public'
  AND table_name IN ('societe','taux_tva','fournisseur','facture_achat','ligne_facture_achat',
      'exercice','periode','journal','compte_comptable','ecriture','ligne_ecriture',
      'transmission_peppol','journal_audit','avenant','ligne_avenant');
-- H2 : colonnes réelles des tables touchées (à comparer avec b2_00)
SELECT table_name, column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name IN ('devis','ligne_devis','facture','ligne_facture','client','journal_audit','utilisateur')
ORDER BY table_name, ordinal_position;
-- H3 : taux de TVA hors liste (bloquants pour la reprise). Attendu : 0 ligne.
SELECT 'ligne_devis' AS origine, id_ligne_devis AS id, tva FROM ligne_devis
WHERE tva IS NOT NULL AND tva NOT IN (0,6,12,21)
UNION ALL
SELECT 'ligne_facture', id_ligne_facture, tva FROM ligne_facture
WHERE tva IS NOT NULL AND tva NOT IN (0,6,12,21);
-- H4 : devis ayant plusieurs factures (à relire : double conversion ou vraies étapes ?)
SELECT id_devis, COUNT(*) AS nb_factures
FROM facture WHERE id_devis IS NOT NULL
GROUP BY id_devis HAVING COUNT(*) > 1;
-- H5 : devis déjà acceptés (leur date d'acceptation est inconnue : elle restera vide)
SELECT numero_devis, date_creation, date_maj FROM devis WHERE statut = 'accepte';
