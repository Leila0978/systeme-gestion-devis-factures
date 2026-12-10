-- Aides pour les jeux de données et les tests. BASES DE TEST UNIQUEMENT.
CREATE SCHEMA outils_test;
CREATE FUNCTION outils_test.compta() RETURNS INTEGER LANGUAGE sql AS
$$ SELECT id_utilisateur FROM utilisateur WHERE email = 'comptable@omc.be' $$;

CREATE FUNCTION outils_test.devis(p_numero TEXT, p_client INTEGER, p_bases NUMERIC[], p_taux NUMERIC[],
  p_accepte_le TIMESTAMP DEFAULT NULL) RETURNS INTEGER LANGUAGE plpgsql AS $$
DECLARE v_id INTEGER; v_ht NUMERIC; v_tva NUMERIC; v_presta INTEGER;
BEGIN
  SELECT SUM(base), SUM(ROUND(base * taux / 100, 2)) INTO v_ht, v_tva
  FROM (SELECT u.taux, SUM(u.base) AS base FROM unnest(p_bases, p_taux) AS u(base, taux) GROUP BY u.taux) x;
  INSERT INTO devis (numero_devis, date_validite, statut, montant_ht, montant_tva, montant_ttc, id_client, id_utilisateur)
  VALUES (p_numero, DATE '2027-03-31', 'brouillon', v_ht, v_tva, v_ht + v_tva, p_client, outils_test.compta())
  RETURNING id_devis INTO v_id;
  INSERT INTO ligne_devis (ordre, quantite, prix_unitaire, tva, id_devis, intitule)
  SELECT u.i, 1, u.base, u.taux, v_id, 'Poste ' || u.i
  FROM unnest(p_bases, p_taux) WITH ORDINALITY AS u(base, taux, i);
  IF p_accepte_le IS NOT NULL THEN
    UPDATE devis SET statut = 'accepte', date_acceptation = p_accepte_le WHERE id_devis = v_id;
  END IF;
  RETURN v_id;
END $$;

CREATE FUNCTION outils_test.facture(p_numero TEXT, p_date DATE, p_type_doc TEXT, p_type TEXT,
  p_client INTEGER, p_devis INTEGER, p_bases NUMERIC[], p_taux NUMERIC[],
  p_corrigee INTEGER DEFAULT NULL, p_remplacee INTEGER DEFAULT NULL, p_emettre BOOLEAN DEFAULT TRUE)
RETURNS INTEGER LANGUAGE plpgsql AS $$
DECLARE v_id INTEGER; v_ht NUMERIC; v_tva NUMERIC;
BEGIN
  SELECT SUM(base), SUM(ROUND(base * taux / 100, 2)) INTO v_ht, v_tva
  FROM (SELECT u.taux, SUM(u.base) AS base FROM unnest(p_bases, p_taux) AS u(base, taux) GROUP BY u.taux) x;
  INSERT INTO facture (numero_facture, date_emission, date_echeance, montant_ht, montant_tva, montant_ttc,
    id_client, id_devis, id_utilisateur, type_document, type_facture, motif, id_facture_corrigee, id_facture_remplacee)
  VALUES (p_numero, p_date, p_date + 30, v_ht, v_tva, v_ht + v_tva, p_client, p_devis, outils_test.compta(),
    p_type_doc, p_type, CASE WHEN p_type_doc = 'note_credit' THEN 'Correction (test)' END, p_corrigee, p_remplacee)
  RETURNING id_facture INTO v_id;
  INSERT INTO ligne_facture (ordre, quantite, prix_unitaire, tva, id_facture, intitule)
  SELECT u.i, 1, u.base, u.taux, v_id, 'Poste ' || u.i
  FROM unnest(p_bases, p_taux) WITH ORDINALITY AS u(base, taux, i);
  IF p_emettre THEN UPDATE facture SET statut_document = 'emise' WHERE id_facture = v_id; END IF;
  RETURN v_id;
END $$;

-- écriture OD en brouillon à partir de trois tableaux (compte, débit, crédit)
CREATE FUNCTION outils_test.brouillon(p_comptes TEXT[], p_debits NUMERIC[], p_credits NUMERIC[])
RETURNS INTEGER LANGUAGE plpgsql AS $$
DECLARE v_id INTEGER;
BEGIN
  v_id := fn_nouvelle_ecriture('OD', DATE '2026-12-01', 'Test', outils_test.compta());
  FOR i IN 1 .. array_length(p_comptes,1) LOOP
    PERFORM fn_ajouter_ligne(v_id, p_comptes[i], p_debits[i], p_credits[i]);
  END LOOP;
  RETURN v_id;
END $$;
