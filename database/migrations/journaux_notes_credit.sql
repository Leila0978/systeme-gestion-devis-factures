-- Journaux des notes de crédit : NCV (ventes) et NCA (achats)
-- À exécuter APRÈS b2_05_regles_metier.sql (et après les autres scripts de la base).
-- 1) Autoriser les deux nouveaux codes de journal
ALTER TABLE journal DROP CONSTRAINT ck_journal_code;
ALTER TABLE journal ADD CONSTRAINT ck_journal_code CHECK (code IN ('VEN','ACH','OD','BAN','NCV','NCA'));

-- 2) Créer les deux journaux
INSERT INTO journal (code, libelle) VALUES
 ('NCV','Journal des notes de crédit de vente'),
 ('NCA','Journal des notes de crédit d''achat')
ON CONFLICT (code) DO NOTHING;

-- 3) Une note de crédit de vente est maintenant comptabilisée dans NCV (numéro NCV-AAAA-nnnnnn)
CREATE OR REPLACE FUNCTION comptabiliser_facture(p_id_facture INTEGER, p_user INTEGER)
RETURNS INTEGER LANGUAGE plpgsql AS $$
DECLARE f facture%ROWTYPE; v_id INTEGER; v_orig INTEGER;
BEGIN
  SELECT * INTO f FROM facture WHERE id_facture = p_id_facture FOR UPDATE;  -- verrou
  IF NOT FOUND THEN RAISE EXCEPTION 'CPT : facture inconnue'; END IF;
  IF f.statut_document <> 'emise' THEN RAISE EXCEPTION 'CPT : facture non émise'; END IF;
  IF EXISTS (SELECT 1 FROM ecriture WHERE id_facture = p_id_facture) THEN
    RAISE EXCEPTION 'RM-3 : facture % déjà comptabilisée', f.numero_facture
      USING ERRCODE = 'unique_violation';
  END IF;
  IF f.type_document = 'note_credit' THEN   -- note qui annule tout : lien vers l'écriture d'origine
    SELECT e.id_ecriture INTO v_orig FROM ecriture e INNER JOIN facture o ON o.id_facture = e.id_facture
    WHERE o.id_facture = f.id_facture_corrigee AND o.montant_ttc = f.montant_ttc
      AND NOT EXISTS (SELECT 1 FROM ecriture c WHERE c.id_ecriture_corrigee = e.id_ecriture);
  END IF;
  v_id := fn_nouvelle_ecriture(CASE WHEN f.type_document = 'note_credit' THEN 'NCV' ELSE 'VEN' END,
                               CAST(f.date_emission AS DATE), 'Document ' || f.numero_facture,
                               p_user, f.id_facture, NULL, v_orig);
  IF f.type_document = 'facture' THEN
    PERFORM fn_ajouter_ligne(v_id, '400', f.montant_ttc, 0);
    PERFORM fn_ajouter_ligne(v_id, '700', 0, f.montant_ht);
    PERFORM fn_ajouter_ligne(v_id, '451', 0, f.montant_tva);
  ELSE
    PERFORM fn_ajouter_ligne(v_id, '700', f.montant_ht, 0);
    PERFORM fn_ajouter_ligne(v_id, '451', f.montant_tva, 0);
    PERFORM fn_ajouter_ligne(v_id, '400', 0, f.montant_ttc);
  END IF;
  UPDATE ecriture SET statut = 'validee' WHERE id_ecriture = v_id;
  RETURN v_id;
END $$;
