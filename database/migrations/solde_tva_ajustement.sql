-- =====================================================================
-- Correction : facture de SOLDE après acompte refusée à cause des arrondis
-- ---------------------------------------------------------------------
-- Constat (test du prof, 120 devis) : l'acompte de 30 % passe toujours, mais le solde
-- est refusé ~1 fois sur 4 (« RF-1 : dépasse le reste à facturer » ou « RF-2 : le solde
-- doit être égal au reste à facturer »). La TVA est arrondie sur chaque facture :
--   devis 5 295,01 € HT → TVA 1 111,95 € ; acompte 1 588,50 € → TVA 333,59 € ;
--   solde 3 706,51 € → TVA arrondie 778,37 €, mais 1 111,95 − 333,59 = 778,36 € → 1 centime de trop.
-- Règle retenue : TVA du solde = TVA du devis − TVA déjà facturée (par taux).
-- L'écart avec la TVA recalculée sur les lignes (au plus 1 centime par taux) est enregistré
-- dans facture.ajustement_tva ; il est repris par l'état de TVA, le PDF et le XML PEPPOL.
-- Le contrôle de la base accepte cet écart uniquement pour un solde de devis.
-- À lancer après b2_05_regles_metier.sql et 10_tva_etat.sql. Peut être relancé.
-- =====================================================================
BEGIN;

ALTER TABLE facture ADD COLUMN IF NOT EXISTS ajustement_tva NUMERIC(12,2) NOT NULL DEFAULT 0;

CREATE OR REPLACE FUNCTION fn_facture_regles() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE o facture%ROWTYPE; d devis%ROWTYPE;
  v_nb INTEGER; v_ht NUMERIC; v_tva NUMERIC; v_credit NUMERIC; v_plafond NUMERIC; v_deja NUMERIC;
  libres TEXT[] := ARRAY['statut_paiement','montant_paye','montant_restant','notes','version'];
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.statut_document = 'emise' THEN RAISE EXCEPTION 'DOC : un document émis ne se supprime pas'; END IF;
    RETURN OLD;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.statut_document = 'emise' THEN
      RAISE EXCEPTION 'DOC : créer en brouillon, ajouter les lignes, puis émettre';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.statut_document = 'emise' THEN
    IF (to_jsonb(OLD) - libres) IS DISTINCT FROM (to_jsonb(NEW) - libres) THEN
      RAISE EXCEPTION 'DOC : un document émis ne se modifie pas (note de crédit)';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.statut_document <> 'emise' THEN RETURN NEW; END IF;
  IF NEW.ajustement_tva <> 0 AND (NEW.type_document <> 'facture' OR NEW.type_facture IS DISTINCT FROM 'solde'
     OR NEW.id_devis IS NULL OR ABS(NEW.ajustement_tva) > 0.05) THEN
    RAISE EXCEPTION 'DOC : ajustement de TVA réservé au solde d''un devis (arrondi de quelques centimes)';
  END IF;

  -- Émission : au moins une ligne et montants égaux aux lignes (TVA taux par taux)
  SELECT COUNT(*), COALESCE(SUM(total_ligne),0) INTO v_nb, v_ht
  FROM ligne_facture WHERE id_facture = NEW.id_facture;
  IF v_nb = 0 THEN RAISE EXCEPTION 'DOC : au moins une ligne de facture'; END IF;
  IF COALESCE(NEW.remise,0) = 0 THEN
    SELECT COALESCE(SUM(ROUND(x.base * x.taux / 100, 2)),0) INTO v_tva
    FROM (SELECT t.taux, SUM(l.total_ligne) AS base
          FROM ligne_facture l INNER JOIN taux_tva t ON t.id_taux = l.id_taux
          WHERE l.id_facture = NEW.id_facture GROUP BY l.id_taux, t.taux) x;
    -- Solde après acompte : la TVA du solde = TVA du devis − TVA déjà facturée.
    -- L'écart d'arrondi (au plus 1 centime par taux) est enregistré dans ajustement_tva.
    IF NEW.montant_ht <> v_ht OR NEW.montant_tva <> v_tva + NEW.ajustement_tva
       OR NEW.montant_ttc <> NEW.montant_ht + NEW.montant_tva THEN
      RAISE EXCEPTION 'DOC : montants différents des lignes (HT %, TVA %)', v_ht, v_tva + NEW.ajustement_tva;
    END IF;
  END IF;

  IF NEW.type_document = 'note_credit' THEN
    SELECT * INTO o FROM facture WHERE id_facture = NEW.id_facture_corrigee FOR UPDATE;
    IF o.type_document <> 'facture' OR o.statut_document <> 'emise' OR o.id_client <> NEW.id_client THEN
      RAISE EXCEPTION 'RF-5 : la note de crédit corrige une facture émise du même client';
    END IF;
    SELECT COALESCE(SUM(montant_ttc),0) INTO v_credit FROM facture
    WHERE id_facture_corrigee = o.id_facture AND statut_document = 'emise' AND id_facture <> NEW.id_facture;
    IF v_credit + NEW.montant_ttc > o.montant_ttc THEN
      RAISE EXCEPTION 'RF-5 : note de crédit supérieure au montant restant';
    END IF;
    NEW.id_devis := o.id_devis;
    RETURN NEW;
  END IF;

  IF NEW.id_facture_remplacee IS NOT NULL THEN
    SELECT * INTO o FROM facture WHERE id_facture = NEW.id_facture_remplacee FOR UPDATE;
    SELECT COALESCE(SUM(montant_ttc),0) INTO v_credit FROM facture
    WHERE id_facture_corrigee = o.id_facture AND statut_document = 'emise';
    IF o.type_document <> 'facture' OR o.statut_document <> 'emise' OR o.id_client <> NEW.id_client
       OR v_credit <> o.montant_ttc THEN
      RAISE EXCEPTION 'REMP : la facture remplacée doit d''abord être entièrement créditée';
    END IF;
  END IF;

  IF NEW.id_devis IS NOT NULL THEN
    -- verrou sur le devis : deux factures d'étape simultanées passent l'une après l'autre
    SELECT * INTO d FROM devis WHERE id_devis = NEW.id_devis FOR UPDATE;
    IF d.statut <> 'accepte' THEN RAISE EXCEPTION 'RF-4 : devis non accepté'; END IF;
    IF d.id_client <> NEW.id_client THEN RAISE EXCEPTION 'RF-4 : client différent du devis'; END IF;
    SELECT devis_ttc + avenants_ttc, net_facture INTO v_plafond, v_deja
    FROM v_reste_a_facturer WHERE id_devis = NEW.id_devis;
    IF EXISTS (SELECT 1 FROM facture f WHERE f.id_devis = NEW.id_devis AND f.type_facture = 'solde'
          AND f.statut_document = 'emise' AND f.id_facture <> NEW.id_facture
          AND f.montant_ttc > COALESCE((SELECT SUM(n.montant_ttc) FROM facture n
               WHERE n.id_facture_corrigee = f.id_facture AND n.statut_document = 'emise'),0)
          AND NOT EXISTS (SELECT 1 FROM avenant a WHERE a.id_devis = f.id_devis
               AND a.statut = 'accepte' AND a.date_acceptation > f.date_emission)) THEN
      RAISE EXCEPTION 'RF-3 : le solde est déjà émis';
    END IF;
    IF v_deja + NEW.montant_ttc > v_plafond THEN RAISE EXCEPTION 'RF-1 : dépasse le reste à facturer'; END IF;
    IF NEW.type_facture = 'solde' AND NEW.montant_ttc <> v_plafond - v_deja THEN
      RAISE EXCEPTION 'RF-2 : le solde doit être égal au reste à facturer';
    END IF;
  END IF;
  RETURN NEW;
END $$;

-- État de TVA : l'ajustement du solde est ajouté à la TVA du taux le plus élevé (utils/tva.js)
CREATE OR REPLACE VIEW v_tva_ventes_base AS
SELECT f.id_facture,
       f.numero_facture,
       f.type_document,
       f.date_emission::date              AS date_document,
       COALESCE(t.taux, lf.tva)           AS taux,
       SUM(lf.quantite * lf.prix_unitaire) AS base,
       COALESCE(f.remise, 0)              AS remise,
       f.montant_tva,
       f.ajustement_tva
FROM facture f
JOIN ligne_facture lf ON lf.id_facture = f.id_facture
LEFT JOIN taux_tva t  ON t.id_taux = lf.id_taux
WHERE f.statut_document = 'emise'
GROUP BY f.id_facture, f.numero_facture, f.type_document, f.date_emission,
         COALESCE(t.taux, lf.tva), f.remise, f.montant_tva, f.ajustement_tva;

COMMIT;
