-- Règles qu'un CHECK ne peut pas exprimer (il ne voit qu'une ligne à la fois) :
-- vues, déclencheurs (triggers) et fonctions. Même principe que le script 07 du livrable 2.
BEGIN;
---------------------------------------------------------------- Vues
CREATE VIEW v_avenant_totaux AS
SELECT a.id_avenant, a.id_devis, a.statut,
       COALESCE(SUM(x.base),0) AS montant_ht,
       COALESCE(SUM(ROUND(x.base * x.taux / 100, 2)),0) AS montant_tva,
       COALESCE(SUM(x.base + ROUND(x.base * x.taux / 100, 2)),0) AS montant_ttc
FROM avenant a
LEFT JOIN (SELECT l.id_avenant, t.taux, SUM(ROUND(l.quantite * l.prix_unitaire, 2)) AS base
           FROM ligne_avenant l INNER JOIN taux_tva t ON t.id_taux = l.id_taux
           GROUP BY l.id_avenant, l.id_taux, t.taux) x ON x.id_avenant = a.id_avenant
GROUP BY a.id_avenant, a.id_devis, a.statut;

CREATE VIEW v_reste_a_facturer AS
SELECT d.id_devis, d.numero_devis, d.montant_ttc AS devis_ttc,
  COALESCE((SELECT SUM(montant_ttc) FROM v_avenant_totaux a
            WHERE a.id_devis = d.id_devis AND a.statut = 'accepte'),0) AS avenants_ttc,
  COALESCE((SELECT SUM(CASE WHEN f.type_document = 'facture' THEN f.montant_ttc ELSE -f.montant_ttc END)
            FROM facture f WHERE f.id_devis = d.id_devis AND f.statut_document = 'emise'),0) AS net_facture
FROM devis d WHERE d.statut = 'accepte';

CREATE VIEW v_chaine_correction AS
SELECT o.numero_facture AS originale, n.numero_facture AS note_credit, r.numero_facture AS remplacement
FROM facture o
LEFT JOIN facture n ON n.id_facture_corrigee = o.id_facture
LEFT JOIN facture r ON r.id_facture_remplacee = o.id_facture
WHERE o.type_document = 'facture' AND (n.id_facture IS NOT NULL OR r.id_facture IS NOT NULL);

CREATE VIEW v_journal_ecritures AS
SELECT j.code AS journal, e.numero, e.date_ecriture, e.libelle, e.statut,
       c.numero AS compte, l.debit, l.credit,
       f.numero_facture, o.numero_facture AS facture_corrigee, ec.numero AS ecriture_corrigee
FROM ecriture e
INNER JOIN journal j ON j.id_journal = e.id_journal
INNER JOIN ligne_ecriture l ON l.id_ecriture = e.id_ecriture
INNER JOIN compte_comptable c ON c.id_compte = l.id_compte
LEFT JOIN facture f ON f.id_facture = e.id_facture
LEFT JOIN facture o ON o.id_facture = f.id_facture_corrigee
LEFT JOIN ecriture ec ON ec.id_ecriture = e.id_ecriture_corrigee;

---------------------------------------------------------------- Valeurs par défaut (ancien code)
CREATE FUNCTION fn_ligne_defaut() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.id_taux IS NULL THEN
    SELECT id_taux INTO NEW.id_taux FROM taux_tva WHERE regime = 'normal' AND taux = COALESCE(NEW.tva,21);
  END IF;
  IF NEW.intitule IS NULL THEN
    NEW.intitule := LEFT(COALESCE(NULLIF(NEW.description_personnalisee,''),
        (SELECT nom FROM prestation_service WHERE id_prestation = NEW.id_prestation), 'Poste'),255);
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_a_defaut BEFORE INSERT ON ligne_devis   FOR EACH ROW EXECUTE FUNCTION fn_ligne_defaut();
CREATE TRIGGER trg_a_defaut BEFORE INSERT ON ligne_facture FOR EACH ROW EXECUTE FUNCTION fn_ligne_defaut();

CREATE FUNCTION fn_facture_defaut() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.id_societe IS NULL THEN SELECT MIN(id_societe) INTO NEW.id_societe FROM societe; END IF;
  IF NEW.type_document = 'facture' AND NEW.type_facture IS NULL THEN NEW.type_facture := 'solde'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_a_defaut BEFORE INSERT ON facture FOR EACH ROW EXECUTE FUNCTION fn_facture_defaut();

---------------------------------------------------------------- Devis accepté conservé (A.2.2)
CREATE FUNCTION fn_devis_fige() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE exclus TEXT[] := ARRAY['notes','date_maj'];
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.statut = 'accepte' THEN RAISE EXCEPTION 'DEV : créer le devis, ses postes, puis l''accepter'; END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    IF OLD.statut = 'accepte' THEN RAISE EXCEPTION 'DEV : un devis accepté ne se supprime pas'; END IF;
    RETURN OLD;
  END IF;
  IF OLD.statut = 'accepte' THEN
    IF OLD.date_acceptation IS NULL THEN exclus := exclus || 'date_acceptation'::TEXT; END IF;
    IF (to_jsonb(OLD) - exclus) IS DISTINCT FROM (to_jsonb(NEW) - exclus) THEN
      RAISE EXCEPTION 'DEV : un devis accepté ne se modifie pas (créer un avenant)';
    END IF;
  ELSIF NEW.statut = 'accepte' THEN
    IF NOT EXISTS (SELECT 1 FROM ligne_devis WHERE id_devis = NEW.id_devis) THEN
      RAISE EXCEPTION 'DEV : impossible d''accepter un devis sans poste';
    END IF;
    NEW.date_acceptation := COALESCE(NEW.date_acceptation, CURRENT_TIMESTAMP);
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_devis_fige BEFORE INSERT OR UPDATE OR DELETE ON devis
  FOR EACH ROW EXECUTE FUNCTION fn_devis_fige();

CREATE FUNCTION fn_ligne_devis_figee() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_id INTEGER; v_statut TEXT;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    SELECT statut INTO v_statut FROM devis WHERE id_devis = OLD.id_devis FOR SHARE;
    IF v_statut = 'accepte' THEN RAISE EXCEPTION 'DEV : les postes d''un devis accepté sont figés'; END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  SELECT statut INTO v_statut FROM devis WHERE id_devis = NEW.id_devis FOR SHARE;
  IF v_statut = 'accepte' THEN RAISE EXCEPTION 'DEV : les postes d''un devis accepté sont figés'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_ligne_devis_figee BEFORE INSERT OR UPDATE OR DELETE ON ligne_devis
  FOR EACH ROW EXECUTE FUNCTION fn_ligne_devis_figee();

---------------------------------------------------------------- Avenant (A.2.2)
CREATE FUNCTION fn_avenant_regles() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_statut TEXT; exclus TEXT[] := ARRAY[]::TEXT[];
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.statut <> 'propose' THEN RAISE EXCEPTION 'AV : un avenant accepté ou refusé est conservé'; END IF;
    RETURN OLD;
  END IF;
  IF TG_OP = 'INSERT' THEN
    SELECT statut INTO v_statut FROM devis WHERE id_devis = NEW.id_devis FOR SHARE;
    IF v_statut <> 'accepte' THEN RAISE EXCEPTION 'AV : un avenant porte sur un devis accepté'; END IF;
    IF NEW.statut <> 'propose' THEN RAISE EXCEPTION 'AV : un avenant est d''abord proposé'; END IF;
    RETURN NEW;
  END IF;
  IF OLD.statut <> 'propose' THEN
    IF OLD.numero_avenant IS NULL THEN exclus := ARRAY['numero_avenant']; END IF;
    IF (to_jsonb(OLD) - exclus) IS DISTINCT FROM (to_jsonb(NEW) - exclus) THEN
      RAISE EXCEPTION 'AV : avenant déjà traité, il ne se modifie pas';
    END IF;
  ELSIF NEW.statut = 'accepte' THEN
    IF NOT EXISTS (SELECT 1 FROM ligne_avenant WHERE id_avenant = NEW.id_avenant) THEN
      RAISE EXCEPTION 'AV : avenant sans ligne';
    END IF;
    NEW.date_acceptation := COALESCE(NEW.date_acceptation, CURRENT_TIMESTAMP);
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_avenant BEFORE INSERT OR UPDATE OR DELETE ON avenant
  FOR EACH ROW EXECUTE FUNCTION fn_avenant_regles();

CREATE FUNCTION fn_ligne_avenant_figee() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_statut TEXT;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    SELECT statut INTO v_statut FROM avenant WHERE id_avenant = OLD.id_avenant FOR SHARE;
    IF v_statut <> 'propose' THEN RAISE EXCEPTION 'AV : lignes figées'; END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  SELECT statut INTO v_statut FROM avenant WHERE id_avenant = NEW.id_avenant FOR SHARE;
  IF v_statut <> 'propose' THEN RAISE EXCEPTION 'AV : lignes figées'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_ligne_avenant BEFORE INSERT OR UPDATE OR DELETE ON ligne_avenant
  FOR EACH ROW EXECUTE FUNCTION fn_ligne_avenant_figee();

---------------------------------------------------------------- Factures et notes de crédit
CREATE FUNCTION fn_facture_regles() RETURNS trigger LANGUAGE plpgsql AS $$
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

  -- Émission : au moins une ligne et montants égaux aux lignes (TVA taux par taux)
  SELECT COUNT(*), COALESCE(SUM(total_ligne),0) INTO v_nb, v_ht
  FROM ligne_facture WHERE id_facture = NEW.id_facture;
  IF v_nb = 0 THEN RAISE EXCEPTION 'DOC : au moins une ligne de facture'; END IF;
  IF COALESCE(NEW.remise,0) = 0 THEN
    SELECT COALESCE(SUM(ROUND(x.base * x.taux / 100, 2)),0) INTO v_tva
    FROM (SELECT t.taux, SUM(l.total_ligne) AS base
          FROM ligne_facture l INNER JOIN taux_tva t ON t.id_taux = l.id_taux
          WHERE l.id_facture = NEW.id_facture GROUP BY l.id_taux, t.taux) x;
    IF NEW.montant_ht <> v_ht OR NEW.montant_tva <> v_tva OR NEW.montant_ttc <> v_ht + v_tva THEN
      RAISE EXCEPTION 'DOC : montants différents des lignes (HT %, TVA %)', v_ht, v_tva;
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
CREATE TRIGGER trg_facture_regles BEFORE INSERT OR UPDATE OR DELETE ON facture
  FOR EACH ROW EXECUTE FUNCTION fn_facture_regles();

CREATE FUNCTION fn_ligne_facture_figee() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_statut TEXT;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    SELECT statut_document INTO v_statut FROM facture WHERE id_facture = OLD.id_facture FOR SHARE;
    IF v_statut = 'emise' THEN RAISE EXCEPTION 'DOC : les lignes d''un document émis sont figées'; END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  SELECT statut_document INTO v_statut FROM facture WHERE id_facture = NEW.id_facture FOR SHARE;
  IF v_statut = 'emise' THEN RAISE EXCEPTION 'DOC : les lignes d''un document émis sont figées'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_ligne_facture_figee BEFORE INSERT OR UPDATE OR DELETE ON ligne_facture
  FOR EACH ROW EXECUTE FUNCTION fn_ligne_facture_figee();

---------------------------------------------------------------- Partie double
CREATE FUNCTION fn_ecriture_regles() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE p periode%ROWTYPE; v_nb INTEGER; v_d NUMERIC; v_c NUMERIC;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.statut = 'validee' THEN RAISE EXCEPTION 'RM-4 : une écriture validée ne se supprime pas'; END IF;
    RETURN OLD;
  END IF;
  IF TG_OP = 'INSERT' AND NEW.statut <> 'brouillon' THEN
    RAISE EXCEPTION 'RM-1 : une écriture se crée en brouillon';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF OLD.statut = 'validee' THEN RAISE EXCEPTION 'RM-4 : une écriture validée ne se modifie pas'; END IF;
  END IF;
  SELECT * INTO p FROM periode WHERE id_periode = NEW.id_periode FOR SHARE;
  IF p.date_cloture IS NOT NULL THEN RAISE EXCEPTION 'RM-2 : période clôturée'; END IF;
  IF NEW.date_ecriture NOT BETWEEN p.date_debut AND p.date_fin THEN
    RAISE EXCEPTION 'RM-2 : date hors de la période';
  END IF;
  IF NEW.statut = 'validee' THEN
    SELECT COUNT(*), COALESCE(SUM(debit),0), COALESCE(SUM(credit),0) INTO v_nb, v_d, v_c
    FROM ligne_ecriture WHERE id_ecriture = NEW.id_ecriture;
    IF v_nb < 2 THEN RAISE EXCEPTION 'RM-1 : au moins deux lignes (% trouvée)', v_nb; END IF;
    IF v_d <> v_c THEN RAISE EXCEPTION 'RM-1 : écriture déséquilibrée (débit %, crédit %)', v_d, v_c; END IF;
    NEW.date_validation := CURRENT_TIMESTAMP;
    -- Journal d'audit : sans validateur précisé, c'est l'utilisateur qui a passé l'écriture
    NEW.id_utilisateur_validation := COALESCE(NEW.id_utilisateur_validation, NEW.id_utilisateur);
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_ecriture_regles BEFORE INSERT OR UPDATE OR DELETE ON ecriture
  FOR EACH ROW EXECUTE FUNCTION fn_ecriture_regles();

CREATE FUNCTION fn_ligne_ecriture_figee() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_statut TEXT;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    SELECT statut INTO v_statut FROM ecriture WHERE id_ecriture = OLD.id_ecriture FOR SHARE;
    IF v_statut = 'validee' THEN RAISE EXCEPTION 'RM-4 : lignes d''une écriture validée figées'; END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  SELECT statut INTO v_statut FROM ecriture WHERE id_ecriture = NEW.id_ecriture FOR SHARE;
  IF v_statut = 'validee' THEN RAISE EXCEPTION 'RM-4 : lignes d''une écriture validée figées'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_ligne_ecriture_figee BEFORE INSERT OR UPDATE OR DELETE ON ligne_ecriture
  FOR EACH ROW EXECUTE FUNCTION fn_ligne_ecriture_figee();

---------------------------------------------------------------- Traitements
CREATE FUNCTION fn_periode(p_date DATE) RETURNS INTEGER LANGUAGE plpgsql AS $$
DECLARE v_id INTEGER;
BEGIN
  SELECT id_periode INTO v_id FROM periode
  WHERE type = 'trimestre' AND p_date BETWEEN date_debut AND date_fin;
  IF v_id IS NULL THEN RAISE EXCEPTION 'RM-2 : aucune période pour le %', p_date; END IF;
  RETURN v_id;
END $$;

CREATE FUNCTION fn_nouvelle_ecriture(p_journal TEXT, p_date DATE, p_libelle TEXT, p_user INTEGER,
  p_facture INTEGER DEFAULT NULL, p_achat INTEGER DEFAULT NULL, p_corrigee INTEGER DEFAULT NULL)
RETURNS INTEGER LANGUAGE plpgsql AS $$
DECLARE v_id INTEGER; v_prefixe TEXT := p_journal || '-' || to_char(p_date,'YYYY') || '-'; v_n INTEGER;
BEGIN
  -- Numéro continu par journal et par année (VEN-2026-000001, ACH-2026-000001…) :
  -- le verrou fait passer l'une après l'autre deux écritures simultanées du même journal.
  PERFORM pg_advisory_xact_lock(hashtext('ecriture-' || v_prefixe));
  SELECT COALESCE(MAX(CAST(SUBSTRING(numero FROM '[0-9]+$') AS INTEGER)), 0) + 1 INTO v_n
  FROM ecriture WHERE numero LIKE v_prefixe || '%';
  INSERT INTO ecriture (numero, date_ecriture, libelle, id_journal, id_periode, id_utilisateur,
                        id_facture, id_facture_achat, id_ecriture_corrigee)
  VALUES (v_prefixe || lpad(v_n::TEXT,6,'0'),
          p_date, p_libelle, (SELECT id_journal FROM journal WHERE code = p_journal),
          fn_periode(p_date), p_user, p_facture, p_achat, p_corrigee)
  RETURNING id_ecriture INTO v_id;
  RETURN v_id;
END $$;

CREATE FUNCTION fn_ajouter_ligne(p_ecriture INTEGER, p_compte TEXT, p_debit NUMERIC, p_credit NUMERIC)
RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  IF p_debit = 0 AND p_credit = 0 THEN RETURN; END IF;
  INSERT INTO ligne_ecriture (debit, credit, id_ecriture, id_compte)
  VALUES (p_debit, p_credit, p_ecriture, (SELECT id_compte FROM compte_comptable WHERE numero = p_compte));
END $$;

CREATE FUNCTION comptabiliser_facture(p_id_facture INTEGER, p_user INTEGER)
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
  v_id := fn_nouvelle_ecriture('VEN', CAST(f.date_emission AS DATE), 'Document ' || f.numero_facture,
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

CREATE FUNCTION comptabiliser_achat(p_id_achat INTEGER, p_user INTEGER)
RETURNS INTEGER LANGUAGE plpgsql AS $$
DECLARE a facture_achat%ROWTYPE; v_id INTEGER; v_ht NUMERIC; v_tva NUMERIC; v_ded NUMERIC;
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
  v_id := fn_nouvelle_ecriture('ACH', a.date_facture, 'Achat ' || a.numero_fournisseur, p_user, NULL, a.id_facture_achat);
  PERFORM fn_ajouter_ligne(v_id, '601', v_ht + v_tva - v_ded, 0);
  PERFORM fn_ajouter_ligne(v_id, '411', v_ded, 0);
  PERFORM fn_ajouter_ligne(v_id, '440', 0, a.montant_ttc);
  UPDATE ecriture SET statut = 'validee' WHERE id_ecriture = v_id;
  RETURN v_id;
END $$;

CREATE FUNCTION contre_passer(p_id_ecriture INTEGER, p_date DATE, p_motif TEXT, p_user INTEGER)
RETURNS INTEGER LANGUAGE plpgsql AS $$
DECLARE o ecriture%ROWTYPE; v_id INTEGER;
BEGIN
  SELECT * INTO o FROM ecriture WHERE id_ecriture = p_id_ecriture FOR UPDATE;
  IF NOT FOUND OR o.statut <> 'validee' THEN RAISE EXCEPTION 'RM-4 : seule une écriture validée se contre-passe'; END IF;
  IF EXISTS (SELECT 1 FROM ecriture WHERE id_ecriture_corrigee = p_id_ecriture) THEN
    RAISE EXCEPTION 'RM-4 : écriture déjà contre-passée' USING ERRCODE = 'unique_violation';
  END IF;
  v_id := fn_nouvelle_ecriture((SELECT code FROM journal WHERE id_journal = o.id_journal), p_date,
            'Contre-écriture ' || o.numero || ' : ' || p_motif, p_user, NULL, NULL, o.id_ecriture);
  INSERT INTO ligne_ecriture (debit, credit, libelle, id_ecriture, id_compte)
  SELECT credit, debit, libelle, v_id, id_compte FROM ligne_ecriture WHERE id_ecriture = p_id_ecriture;
  UPDATE ecriture SET statut = 'validee' WHERE id_ecriture = v_id;
  RETURN v_id;
END $$;

-- A.4.2 : remboursement = écriture de banque à la date réelle du virement (400 D / 550 C), liée à la note de crédit.
CREATE FUNCTION enregistrer_remboursement(p_note INTEGER, p_date DATE, p_montant NUMERIC, p_reference TEXT, p_user INTEGER)
RETURNS INTEGER LANGUAGE plpgsql AS $$
DECLARE n facture%ROWTYPE; v_deja NUMERIC; v_id INTEGER;
BEGIN
  IF p_reference IS NULL OR btrim(p_reference) = '' THEN RAISE EXCEPTION 'RB-1 : référence du virement obligatoire'; END IF;
  IF p_montant IS NULL OR p_montant <= 0 THEN RAISE EXCEPTION 'RB-1 : montant invalide'; END IF;
  SELECT * INTO n FROM facture WHERE id_facture = p_note FOR UPDATE;   -- verrou : deux remboursements simultanés se suivent
  IF NOT FOUND OR n.type_document <> 'note_credit' OR n.statut_document <> 'emise' THEN
    RAISE EXCEPTION 'RB-1 : le remboursement porte sur une note de crédit émise';
  END IF;
  SELECT COALESCE(SUM(l.debit),0) INTO v_deja
  FROM ecriture e JOIN ligne_ecriture l ON l.id_ecriture = e.id_ecriture
  JOIN compte_comptable c ON c.id_compte = l.id_compte AND c.numero = '400'
  WHERE e.id_note_credit_remboursement = p_note;
  IF v_deja + p_montant > n.montant_ttc THEN
    RAISE EXCEPTION 'RB-2 : remboursement supérieur au crédit remboursable (% déjà remboursé, % demandé, % maximum)', v_deja, p_montant, n.montant_ttc;
  END IF;
  v_id := fn_nouvelle_ecriture('BAN', p_date, 'Remboursement ' || n.numero_facture, p_user);
  UPDATE ecriture SET id_note_credit_remboursement = p_note, reference_virement = p_reference WHERE id_ecriture = v_id;
  PERFORM fn_ajouter_ligne(v_id, '400', p_montant, 0);
  PERFORM fn_ajouter_ligne(v_id, '550', 0, p_montant);
  UPDATE ecriture SET statut = 'validee' WHERE id_ecriture = v_id;
  RETURN v_id;
END $$;
COMMIT;
