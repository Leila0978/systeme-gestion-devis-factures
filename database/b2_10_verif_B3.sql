-- Nos requêtes de contrôle sur omc_test_b3 (elles ne remplacent pas les vues de la partie 3).
-- 1) TVA due T4 par taux. Attendu : 0 % 0,00 | 6 % 60,00 | 21 % 557,34 -> total 617,34
SELECT taux, SUM(signe * base) AS base_ht, SUM(signe * ROUND(base * taux / 100, 2)) AS tva
FROM (SELECT f.id_facture, t.taux, SUM(l.total_ligne) AS base,
             CASE WHEN f.type_document = 'note_credit' THEN -1 ELSE 1 END AS signe
      FROM facture f
      INNER JOIN ligne_facture l ON l.id_facture = f.id_facture
      INNER JOIN taux_tva t ON t.id_taux = l.id_taux
      WHERE f.statut_document = 'emise' AND f.date_emission >= DATE '2026-10-01' AND f.date_emission < DATE '2027-01-01'
      GROUP BY f.id_facture, t.taux, f.type_document) x
GROUP BY taux ORDER BY taux;
-- 2) TVA déductible T4. Attendu : 640,50
SELECT SUM(tva_deductible) AS tva_deductible FROM facture_achat
WHERE date_facture BETWEEN DATE '2026-10-01' AND DATE '2026-12-31';
-- 3) Écritures T4. Attendu : 451 = 533,34 ; 411 = 640,50
SELECT compte, CASE WHEN compte = '451' THEN SUM(credit - debit) ELSE SUM(debit - credit) END AS solde
FROM v_journal_ecritures
WHERE compte IN ('451','411') AND statut = 'validee' AND date_ecriture BETWEEN DATE '2026-10-01' AND DATE '2026-12-31'
GROUP BY compte ORDER BY compte;
-- 4) Documents émis sans écriture. Attendu : FACT-2026-0105, TVA 84,00
SELECT f.numero_facture, f.montant_tva FROM facture f
LEFT JOIN ecriture e ON e.id_facture = f.id_facture AND e.statut = 'validee'
WHERE f.statut_document = 'emise' AND e.id_ecriture IS NULL;
-- 5) Par mois. Attendu (due ; déductible) : 10 = 525 ; 630 | 11 = 102 ; 0 | 12 = -9,66 ; 10,50
SELECT mois, SUM(due) AS tva_due, SUM(deductible) AS tva_deductible FROM (
  SELECT CAST(EXTRACT(MONTH FROM date_emission) AS INTEGER) AS mois,
         CASE WHEN type_document = 'note_credit' THEN -montant_tva ELSE montant_tva END AS due, 0 AS deductible
  FROM facture WHERE statut_document = 'emise' AND date_emission >= DATE '2026-10-01' AND date_emission < DATE '2027-01-01'
  UNION ALL
  SELECT CAST(EXTRACT(MONTH FROM date_facture) AS INTEGER), 0, tva_deductible
  FROM facture_achat WHERE date_facture BETWEEN DATE '2026-10-01' AND DATE '2026-12-31') y
GROUP BY mois ORDER BY mois;

-- Contrôles avec les VUES de la partie 3 (ref/10_tva_etat.sql, à lancer après nos scripts 02 à 05 et le jeu 07).
-- Attendu sur le trimestre T4 2026 : tva_451 = 533.34 ; tva_411 = 640.50
SELECT SUM(tva_451) AS tva_451, SUM(tva_411) AS tva_411
FROM v_tva_ecritures WHERE date_ecriture BETWEEN DATE '2026-10-01' AND DATE '2026-12-31';
-- Attendu : le document FACT-2026-0105 apparaît dans les ventes mais sans écriture (écart de 84.00)
SELECT v.numero_facture, v.montant_tva
FROM v_tva_ventes_base v LEFT JOIN ecriture e ON e.id_facture = v.id_facture
WHERE e.id_ecriture IS NULL AND v.date_document BETWEEN DATE '2026-10-01' AND DATE '2026-12-31';
