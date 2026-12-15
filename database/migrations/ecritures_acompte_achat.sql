-- =====================================================================
-- Écritures demandées par le prof (point 11) :
--   1. Acompte : il n'est plus comptabilisé comme une vente.
--      Facture d'acompte  : 400 Clients D (TTC) / 46 Acomptes reçus C (HT) / 451 TVA C
--      Facture de solde   : 400 Clients D (TTC du solde) + 46 Acomptes reçus D (acomptes repris)
--                           / 700 Ventes C (HT total de la vente) / 451 TVA C
--      Note de crédit sur un acompte : 46 au lieu de 700.
--   2. Note de crédit d'achat (journal NCA, prévu mais pas alimenté jusqu'ici) :
--      440 Fournisseurs D (TTC) / 601 Achats C / 411 TVA à récupérer C (part déductible).
--   3. Comptes pour l'amortissement et le crédit (si le PCMN complet n'est pas chargé) :
--      46, 173 Établissements de crédit, 650 Charges des dettes. 2410 / 2419 / 6302 existent déjà.
--      Amortissement et crédit passent par la saisie manuelle (journaux OD et BAN).
-- À lancer après migrations/journaux_notes_credit.sql et solde_tva_ajustement.sql. Peut être relancé.
-- =====================================================================
BEGIN;

INSERT INTO compte_comptable (numero, libelle, classe, type) VALUES
 ('46',  'Acomptes reçus sur commandes', 4, 'passif'),
 ('173', 'Établissements de crédit', 1, 'passif'),
 ('650', 'Charges des dettes', 6, 'charge')
ON CONFLICT (numero) DO NOTHING;

-- Note de crédit d'achat : même table que la facture d'achat, liée à la facture corrigée
ALTER TABLE facture_achat ADD COLUMN IF NOT EXISTS type_document VARCHAR(12) NOT NULL DEFAULT 'facture';
ALTER TABLE facture_achat ADD COLUMN IF NOT EXISTS id_achat_corrige INTEGER REFERENCES facture_achat(id_facture_achat);
ALTER TABLE facture_achat ADD COLUMN IF NOT EXISTS motif VARCHAR(255);
ALTER TABLE facture_achat DROP CONSTRAINT IF EXISTS ck_achat_type_document;
ALTER TABLE facture_achat ADD CONSTRAINT ck_achat_type_document CHECK (
  (type_document = 'facture' AND id_achat_corrige IS NULL)
  OR (type_document = 'note_credit' AND id_achat_corrige IS NOT NULL));

CREATE OR REPLACE FUNCTION comptabiliser_facture(p_id_facture INTEGER, p_user INTEGER)
RETURNS INTEGER LANGUAGE plpgsql AS $$
DECLARE f facture%ROWTYPE; o facture%ROWTYPE; v_id INTEGER; v_orig INTEGER; v_reprise NUMERIC := 0;
BEGIN
  SELECT * INTO f FROM facture WHERE id_facture = p_id_facture FOR UPDATE;  -- verrou
  IF NOT FOUND THEN RAISE EXCEPTION 'CPT : facture inconnue'; END IF;
  IF f.statut_document <> 'emise' THEN RAISE EXCEPTION 'CPT : facture non émise'; END IF;
  IF EXISTS (SELECT 1 FROM ecriture WHERE id_facture = p_id_facture) THEN
    RAISE EXCEPTION 'RM-3 : facture % déjà comptabilisée', f.numero_facture
      USING ERRCODE = 'unique_violation';
  END IF;
  IF f.type_document = 'note_credit' THEN   -- note qui annule tout : lien vers l'écriture d'origine
    SELECT * INTO o FROM facture WHERE id_facture = f.id_facture_corrigee;
    SELECT e.id_ecriture INTO v_orig FROM ecriture e INNER JOIN facture x ON x.id_facture = e.id_facture
    WHERE x.id_facture = f.id_facture_corrigee AND x.montant_ttc = f.montant_ttc
      AND NOT EXISTS (SELECT 1 FROM ecriture c WHERE c.id_ecriture_corrigee = e.id_ecriture);
  END IF;
  v_id := fn_nouvelle_ecriture(CASE WHEN f.type_document = 'note_credit' THEN 'NCV' ELSE 'VEN' END,
                               CAST(f.date_emission AS DATE), 'Document ' || f.numero_facture,
                               p_user, f.id_facture, NULL, v_orig);
  IF f.type_document = 'facture' AND f.type_facture = 'acompte' THEN
    -- Acompte reçu : une dette envers le client tant que le travail n'est pas fait (pas une vente)
    PERFORM fn_ajouter_ligne(v_id, '400', f.montant_ttc, 0);
    PERFORM fn_ajouter_ligne(v_id, '46', 0, f.montant_ht);
    PERFORM fn_ajouter_ligne(v_id, '451', 0, f.montant_tva);
  ELSIF f.type_document = 'facture' THEN
    -- Solde : la vente entière passe en 700 et les acomptes déjà facturés sont repris du compte 46
    IF f.type_facture = 'solde' AND f.id_devis IS NOT NULL AND NOT EXISTS (
         SELECT 1 FROM facture s WHERE s.id_devis = f.id_devis AND s.type_document = 'facture'
           AND s.type_facture = 'solde' AND s.statut_document = 'emise' AND s.id_facture <> f.id_facture) THEN
      SELECT COALESCE(SUM(CASE WHEN x.type_document = 'facture' THEN x.montant_ht ELSE -x.montant_ht END), 0)
      INTO v_reprise
      FROM facture x LEFT JOIN facture a ON a.id_facture = x.id_facture_corrigee
      WHERE x.statut_document = 'emise' AND x.id_facture <> f.id_facture
        AND ((x.type_document = 'facture' AND x.id_devis = f.id_devis AND x.type_facture = 'acompte')
          OR (x.type_document = 'note_credit' AND a.id_devis = f.id_devis AND a.type_facture = 'acompte'));
    END IF;
    PERFORM fn_ajouter_ligne(v_id, '400', f.montant_ttc, 0);
    PERFORM fn_ajouter_ligne(v_id, '46', v_reprise, 0);
    PERFORM fn_ajouter_ligne(v_id, '700', 0, f.montant_ht + v_reprise);
    PERFORM fn_ajouter_ligne(v_id, '451', 0, f.montant_tva);
  ELSE
    PERFORM fn_ajouter_ligne(v_id, CASE WHEN o.type_facture = 'acompte' THEN '46' ELSE '700' END, f.montant_ht, 0);
    PERFORM fn_ajouter_ligne(v_id, '451', f.montant_tva, 0);
    PERFORM fn_ajouter_ligne(v_id, '400', 0, f.montant_ttc);
  END IF;
  UPDATE ecriture SET statut = 'validee' WHERE id_ecriture = v_id;
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION comptabiliser_achat(p_id_achat INTEGER, p_user INTEGER)
RETURNS INTEGER LANGUAGE plpgsql AS $$
DECLARE a facture_achat%ROWTYPE; o facture_achat%ROWTYPE; v_id INTEGER;
  v_ht NUMERIC; v_tva NUMERIC; v_ded NUMERIC; v_deja NUMERIC;
BEGIN
  SELECT * INTO a FROM facture_achat WHERE id_facture_achat = p_id_achat FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'CPT : achat inconnu'; END IF;
  IF EXISTS (SELECT 1 FROM ecriture WHERE id_facture_achat = p_id_achat) THEN
    RAISE EXCEPTION 'RM-3 : achat % déjà comptabilisé', a.numero_fournisseur USING ERRCODE = 'unique_violation';
  END IF;
  SELECT SUM(l.base_ht), SUM(ROUND(l.base_ht * t.taux / 100, 2)),
         SUM(ROUND(ROUND(l.base_ht * t.taux / 100, 2) * l.pourcentage_deductible / 100, 2))
  INTO v_ht, v_tva, v_ded
  FROM ligne_facture_achat l INNER JOIN taux_tva t ON t.id_taux = l.id_taux
  WHERE l.id_facture_achat = p_id_achat;
  IF v_ht IS NULL OR v_ht <> a.montant_ht OR v_ded <> a.tva_deductible OR v_ht + v_tva <> a.montant_ttc THEN
    RAISE EXCEPTION 'CPT : montants de l''achat différents de ses lignes';
  END IF;

  IF a.type_document = 'note_credit' THEN
    SELECT * INTO o FROM facture_achat WHERE id_facture_achat = a.id_achat_corrige FOR UPDATE;
    IF NOT FOUND OR o.type_document <> 'facture' OR o.id_fournisseur <> a.id_fournisseur THEN
      RAISE EXCEPTION 'NCA : la note de crédit corrige une facture d''achat du même fournisseur';
    END IF;
    SELECT COALESCE(SUM(montant_ttc), 0) INTO v_deja FROM facture_achat
    WHERE id_achat_corrige = o.id_facture_achat AND id_facture_achat <> a.id_facture_achat;
    IF v_deja + a.montant_ttc > o.montant_ttc THEN
      RAISE EXCEPTION 'NCA : note de crédit supérieure au montant restant de la facture d''achat';
    END IF;
    v_id := fn_nouvelle_ecriture('NCA', a.date_facture, 'Note de crédit d''achat ' || a.numero_fournisseur,
                                 p_user, NULL, a.id_facture_achat);
    PERFORM fn_ajouter_ligne(v_id, '440', a.montant_ttc, 0);
    PERFORM fn_ajouter_ligne(v_id, '601', 0, v_ht + v_tva - v_ded);
    PERFORM fn_ajouter_ligne(v_id, '411', 0, v_ded);
  ELSE
    v_id := fn_nouvelle_ecriture('ACH', a.date_facture, 'Achat ' || a.numero_fournisseur, p_user, NULL, a.id_facture_achat);
    PERFORM fn_ajouter_ligne(v_id, '601', v_ht + v_tva - v_ded, 0);
    PERFORM fn_ajouter_ligne(v_id, '411', v_ded, 0);
    PERFORM fn_ajouter_ligne(v_id, '440', 0, a.montant_ttc);
  END IF;
  UPDATE ecriture SET statut = 'validee' WHERE id_ecriture = v_id;
  RETURN v_id;
END $$;

-- État de TVA : une note de crédit d'achat diminue la TVA déductible (signe appliqué dans utils/tva.js)
CREATE OR REPLACE VIEW v_tva_achats_base AS
SELECT fa.id_facture_achat,
       fa.numero_fournisseur,
       fo.nom                     AS fournisseur,
       fa.date_facture            AS date_document,
       t.taux,
       lfa.base_ht                AS base,
       lfa.pourcentage_deductible,
       fa.tva_deductible,
       fa.type_document
FROM facture_achat fa
JOIN fournisseur fo         ON fo.id_fournisseur = fa.id_fournisseur
JOIN ligne_facture_achat lfa ON lfa.id_facture_achat = fa.id_facture_achat
JOIN taux_tva t             ON t.id_taux = lfa.id_taux;

COMMIT;
