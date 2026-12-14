-- =============================================================================
-- PAIEMENT CONFIRMÉ À LA MAIN (demande du prof du 10/12)
-- -----------------------------------------------------------------------------
-- Qui fait quoi : le client paie par virement ; un utilisateur interne constate
-- le paiement sur le relevé et l'enregistre avec sa date réelle.
-- Règle (règle comptable) : le paiement crée une écriture du journal de banque
--   à la date du paiement : 550 Banque au débit, 400 Clients au crédit.
-- Règle (choix du groupe) : on ne paie pas plus que le montant restant dû
--   (le montant restant tient compte des notes de crédit).
-- Conséquence voulue : un paiement du 15/01/2027 ne change pas le bilan au
--   31/12/2026 (la créance y reste), car le bilan ne prend que les écritures
--   dont la date est inférieure ou égale à la date choisie.
-- =============================================================================
BEGIN;

ALTER TABLE paiement
  ALTER COLUMN mode_paiement SET DEFAULT 'virement',
  ADD COLUMN id_ecriture INTEGER,                 -- l'écriture BAN créée par ce paiement
  ADD COLUMN id_utilisateur INTEGER,              -- qui a confirmé le paiement
  ADD CONSTRAINT uq_paiement_ecriture UNIQUE (id_ecriture),
  ADD CONSTRAINT fk_paiement_ecriture FOREIGN KEY (id_ecriture) REFERENCES ecriture(id_ecriture),
  ADD CONSTRAINT fk_paiement_utilisateur FOREIGN KEY (id_utilisateur) REFERENCES utilisateur(id_utilisateur),
  ADD CONSTRAINT ck_paiement_montant CHECK (montant > 0);

CREATE FUNCTION enregistrer_paiement(p_facture INTEGER, p_date DATE, p_montant NUMERIC,
                                     p_mode TEXT, p_reference TEXT, p_user INTEGER)
RETURNS INTEGER LANGUAGE plpgsql AS $$
DECLARE f facture%ROWTYPE; v_n INTEGER; v_numero TEXT; v_ecr INTEGER; v_paiement INTEGER; v_restant NUMERIC;
BEGIN
  IF p_date IS NULL THEN RAISE EXCEPTION 'PAI : la date du paiement est obligatoire'; END IF;
  IF p_montant IS NULL OR p_montant <= 0 THEN RAISE EXCEPTION 'PAI : le montant doit être positif'; END IF;
  -- La facture est bloquée pendant l'opération : deux paiements simultanés passent l'un après l'autre
  SELECT * INTO f FROM facture WHERE id_facture = p_facture FOR UPDATE;
  IF NOT FOUND OR f.type_document <> 'facture' OR f.statut_document <> 'emise' THEN
    RAISE EXCEPTION 'PAI : un paiement porte sur une facture émise';
  END IF;
  IF p_date < f.date_emission::DATE THEN
    RAISE EXCEPTION 'PAI : le paiement ne peut pas précéder la facture (%)', to_char(f.date_emission, 'DD/MM/YYYY');
  END IF;
  IF p_montant > f.montant_restant THEN
    RAISE EXCEPTION 'PAI : montant supérieur au reste à payer (% € restants)', f.montant_restant;
  END IF;

  -- Numéro continu par année : PAI-2027-001
  PERFORM pg_advisory_xact_lock(hashtext('numero_paiement'));
  SELECT COALESCE(MAX(CAST(SUBSTRING(numero_paiement FROM '[0-9]+$') AS INTEGER)), 0) + 1 INTO v_n
  FROM paiement WHERE numero_paiement LIKE 'PAI-' || to_char(p_date,'YYYY') || '-%';
  v_numero := 'PAI-' || to_char(p_date,'YYYY') || '-' || lpad(v_n::TEXT, 3, '0');

  -- Écriture de banque à la date du paiement
  v_ecr := fn_nouvelle_ecriture('BAN', p_date, 'Paiement ' || f.numero_facture || ' (' || v_numero || ')', p_user);
  PERFORM fn_ajouter_ligne(v_ecr, '550', p_montant, 0);
  PERFORM fn_ajouter_ligne(v_ecr, '400', 0, p_montant);
  UPDATE ecriture SET statut = 'validee' WHERE id_ecriture = v_ecr;

  INSERT INTO paiement (numero_paiement, date_paiement, montant, mode_paiement, reference_transaction,
                        id_facture, id_ecriture, id_utilisateur)
  VALUES (v_numero, p_date, p_montant, COALESCE(NULLIF(p_mode,''), 'virement'), NULLIF(p_reference,''),
          p_facture, v_ecr, p_user)
  RETURNING id_paiement INTO v_paiement;

  -- Suivi de la facture : on voit quelle facture est payée
  v_restant := f.montant_restant - p_montant;
  UPDATE facture SET montant_paye = COALESCE(montant_paye, 0) + p_montant,
                     montant_restant = v_restant,
                     statut_paiement = CASE WHEN v_restant = 0 THEN 'payee' ELSE 'partielle' END
  WHERE id_facture = p_facture;
  RETURN v_paiement;
END $$;

COMMIT;
