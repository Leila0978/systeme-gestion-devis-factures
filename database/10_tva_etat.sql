-- =====================================================================
-- 10_tva_etat.sql — Partie 3 de l'étape 3 : état préparatoire de TVA
-- =====================================================================
-- À exécuter APRÈS les scripts de la partie 2 (tables societe, taux_tva,
-- facture_achat, ligne_facture_achat, ecriture, ligne_ecriture,
-- compte_comptable, colonnes facture.type_document / statut_document,
-- ligne_facture.id_taux).
--
-- Ce script ne supprime rien et ne modifie aucune donnée existante :
--   1. il fixe les valeurs possibles de la périodicité de TVA ;
--   2. il ajoute trois index pour accélérer la recherche par date ;
--   3. il crée trois VUES (lectures seules) utilisées par l'API /api/tva.
-- Il peut être relancé sans risque (IF NOT EXISTS / CREATE OR REPLACE).
-- =====================================================================

BEGIN;

-- 1. Périodicité de TVA de l'entreprise (paramètre du Comptable)
ALTER TABLE societe ALTER COLUMN periodicite_tva SET DEFAULT 'trimestrielle';
UPDATE societe SET periodicite_tva = 'trimestrielle' WHERE periodicite_tva IS NULL;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_societe_periodicite_tva') THEN
    ALTER TABLE societe ADD CONSTRAINT ck_societe_periodicite_tva
      CHECK (periodicite_tva IN ('trimestrielle', 'mensuelle'));
  END IF;
END $$;

-- 2. Index de recherche par période
CREATE INDEX IF NOT EXISTS idx_facture_date_emission ON facture (date_emission);
CREATE INDEX IF NOT EXISTS idx_facture_achat_date ON facture_achat (date_facture);
CREATE INDEX IF NOT EXISTS idx_ecriture_date ON ecriture (date_ecriture);

-- 3a. Ventes : base HT par facture ÉMISE et par taux.
--     Le taux vient de taux_tva (id_taux) ; à défaut, de l'ancienne colonne ligne_facture.tva.
--     Les montants restent positifs : le signe d'une note de crédit est appliqué par l'API.
CREATE OR REPLACE VIEW v_tva_ventes_base AS
SELECT f.id_facture,
       f.numero_facture,
       f.type_document,
       f.date_emission::date              AS date_document,
       COALESCE(t.taux, lf.tva)           AS taux,
       SUM(lf.quantite * lf.prix_unitaire) AS base,
       COALESCE(f.remise, 0)              AS remise,
       f.montant_tva
FROM facture f
JOIN ligne_facture lf ON lf.id_facture = f.id_facture
LEFT JOIN taux_tva t  ON t.id_taux = lf.id_taux
WHERE f.statut_document = 'emise'
GROUP BY f.id_facture, f.numero_facture, f.type_document, f.date_emission,
         COALESCE(t.taux, lf.tva), f.remise, f.montant_tva;

-- 3b. Achats : une ligne par ligne de facture d'achat, avec le pourcentage déductible.
CREATE OR REPLACE VIEW v_tva_achats_base AS
SELECT fa.id_facture_achat,
       fa.numero_fournisseur,
       fo.nom                     AS fournisseur,
       fa.date_facture            AS date_document,
       t.taux,
       lfa.base_ht                AS base,
       lfa.pourcentage_deductible,
       fa.tva_deductible
FROM facture_achat fa
JOIN fournisseur fo         ON fo.id_fournisseur = fa.id_fournisseur
JOIN ligne_facture_achat lfa ON lfa.id_facture_achat = fa.id_facture_achat
JOIN taux_tva t             ON t.id_taux = lfa.id_taux;

-- 3c. Écritures VALIDÉES : montant passé aux comptes de TVA.
--     451 TVA à payer : crédit − débit (une note de crédit donne un montant négatif).
--     411 TVA à récupérer : débit − crédit.
CREATE OR REPLACE VIEW v_tva_ecritures AS
SELECT e.id_ecriture,
       e.numero,
       e.date_ecriture,
       e.id_facture,
       e.id_facture_achat,
       SUM(CASE WHEN c.numero LIKE '451%' THEN le.credit - le.debit ELSE 0 END) AS tva_451,
       SUM(CASE WHEN c.numero LIKE '411%' THEN le.debit - le.credit ELSE 0 END) AS tva_411
FROM ecriture e
JOIN ligne_ecriture le  ON le.id_ecriture = e.id_ecriture
JOIN compte_comptable c ON c.id_compte = le.id_compte
WHERE e.statut = 'validee'
GROUP BY e.id_ecriture, e.numero, e.date_ecriture, e.id_facture, e.id_facture_achat;

COMMIT;

-- Vérification (lecture seule) :
-- SELECT * FROM v_tva_ventes_base WHERE date_document BETWEEN '2026-10-01' AND '2026-12-31';
-- SELECT SUM(tva_451), SUM(tva_411) FROM v_tva_ecritures WHERE date_ecriture BETWEEN '2026-10-01' AND '2026-12-31';
--
-- Retour arrière :
-- DROP VIEW IF EXISTS v_tva_ecritures, v_tva_achats_base, v_tva_ventes_base;
-- DROP INDEX IF EXISTS idx_facture_date_emission, idx_facture_achat_date, idx_ecriture_date;
-- ALTER TABLE societe DROP CONSTRAINT IF EXISTS ck_societe_periodicite_tva;
