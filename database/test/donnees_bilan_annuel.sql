-- =============================================================================
-- DONNÉES DE DÉMO POUR LE BILAN ANNUEL 2027 (point 12 du prof)
-- -----------------------------------------------------------------------------
-- Complète le scénario du prof avec une année d'activité, pour que le bilan et le
-- compte de résultats 2027 aient du contenu dans chaque rubrique.
-- Toutes les pièces passent par les mêmes règles que l'application (triggers,
-- comptabiliser_facture, comptabiliser_achat, enregistrer_paiement) : rien n'est forcé.
--
-- Ventes (journal VEN) : 7 devis, dont 3 avec acompte de 30 % (compte 46).
--   - acompte de décembre sans solde → reste au passif (46 Acomptes reçus) au 31/12 ;
--   - 2 factures non payées et 1 solde payé en partie → créances clients (400) au 31/12.
-- Achats (ACH / NCA) : 4 factures fournisseurs, 1 note de crédit d'achat, 2 factures non payées
--   → dettes fournisseurs (440) au 31/12.
-- Banque et OD : apport en capital, crédit bancaire et mensualités (173 / 650), camionnette
--   d'occasion achetée à un particulier (2410, sans TVA), loyer de l'entrepôt (610, exempté de TVA),
--   amortissement au 31/12 (6302 / 2419).
-- Aucune écriture ne touche 451/411 sans facture : l'état de TVA reste concordant.
-- À lancer après database/test/scenario_prof.sql et migrations/ecritures_acompte_achat.sql.
-- =============================================================================
BEGIN;

INSERT INTO compte_comptable (numero, libelle, classe, type) VALUES
 ('100', 'Capital souscrit', 1, 'passif')
ON CONFLICT (numero) DO NOTHING;

INSERT INTO client (nom, prenom, email, adresse, ville, code_postal, pays, numero_tva, type_client) VALUES
 ('Boulangerie Lemaire SRL', NULL, 'compta@boulangerie-lemaire.demo', 'Chaussée de Mons 210', 'Anderlecht', '1070', 'Belgique', 'BE0450000024', 'professionnel')
ON CONFLICT (email) DO NOTHING;

INSERT INTO fournisseur (nom, adresse, email, numero_entreprise, numero_tva)
SELECT 'SolarParts NV', 'Industrieweg 12, 2030 Antwerpen', 'facturen@solarparts.demo', '0460000031', 'BE0460000031'
WHERE NOT EXISTS (SELECT 1 FROM fournisseur WHERE nom = 'SolarParts NV');

-- Devis accepté d'une ligne à 21 %
CREATE FUNCTION pg_temp.devis(p_client INTEGER, p_date DATE, p_ht NUMERIC, p_libelle TEXT)
RETURNS INTEGER LANGUAGE plpgsql AS $$
DECLARE
  v_admin INTEGER := (SELECT id_utilisateur FROM utilisateur WHERE email = 'admin@omc.be');
  v_21    INTEGER := (SELECT id_taux FROM taux_tva WHERE regime = 'normal' AND taux = 21);
  v_devis INTEGER; v_n INTEGER;
BEGIN
  SELECT COALESCE(MAX(CAST(SUBSTRING(numero_devis FROM '[0-9]+$') AS INTEGER)), 0) + 1 INTO v_n
  FROM devis WHERE numero_devis ~ ('^DEV-' || to_char(p_date,'YYYY') || '-[0-9]+$');
  INSERT INTO devis (numero_devis, date_creation, date_validite, statut, id_client, id_utilisateur,
                     montant_ht, montant_tva, montant_ttc)
  VALUES ('DEV-' || to_char(p_date,'YYYY') || '-' || lpad(v_n::TEXT, 4, '0'), p_date - 10, p_date + 20,
          'brouillon', p_client, v_admin, p_ht, ROUND(p_ht * 0.21, 2), p_ht + ROUND(p_ht * 0.21, 2))
  RETURNING id_devis INTO v_devis;
  INSERT INTO ligne_devis (ordre, quantite, prix_unitaire, tva, description_personnalisee, id_devis, id_taux)
  VALUES (1, 1, p_ht, 21, p_libelle, v_devis, v_21);
  UPDATE devis SET statut = 'accepte', date_acceptation = p_date - 5 WHERE id_devis = v_devis;
  RETURN v_devis;
END $$;

-- Facture d'acompte (p_pct %) ou de solde d'un devis, émise et comptabilisée.
-- Solde : TVA = TVA du devis − TVA déjà facturée (écart d'arrondi dans ajustement_tva).
CREATE FUNCTION pg_temp.facturer(p_devis INTEGER, p_date DATE, p_type TEXT, p_pct NUMERIC)
RETURNS INTEGER LANGUAGE plpgsql AS $$
DECLARE
  v_admin INTEGER := (SELECT id_utilisateur FROM utilisateur WHERE email = 'admin@omc.be');
  v_21    INTEGER := (SELECT id_taux FROM taux_tva WHERE regime = 'normal' AND taux = 21);
  d devis%ROWTYPE; v_ht NUMERIC; v_tva NUMERIC; v_ajust NUMERIC := 0;
  v_deja_ht NUMERIC; v_deja_tva NUMERIC; v_n INTEGER; v_f INTEGER; v_lib TEXT;
BEGIN
  SELECT * INTO d FROM devis WHERE id_devis = p_devis;
  SELECT description_personnalisee INTO v_lib FROM ligne_devis WHERE id_devis = p_devis LIMIT 1;
  IF p_type = 'acompte' THEN
    v_ht := ROUND(d.montant_ht * p_pct / 100, 2);
    v_tva := ROUND(v_ht * 0.21, 2);
    v_lib := 'Acompte ' || p_pct || ' % sur ' || d.numero_devis || ' — ' || v_lib;
  ELSE
    SELECT COALESCE(SUM(CASE WHEN type_document = 'facture' THEN montant_ht ELSE -montant_ht END), 0),
           COALESCE(SUM(CASE WHEN type_document = 'facture' THEN montant_tva ELSE -montant_tva END), 0)
    INTO v_deja_ht, v_deja_tva FROM facture WHERE id_devis = p_devis AND statut_document = 'emise';
    v_ht := d.montant_ht - v_deja_ht;
    v_tva := d.montant_tva - v_deja_tva;
    v_ajust := v_tva - ROUND(v_ht * 0.21, 2);
    IF v_deja_ht > 0 THEN v_lib := 'Solde de ' || d.numero_devis || ' — ' || v_lib; END IF;
  END IF;
  SELECT COALESCE(MAX(CAST(SUBSTRING(numero_facture FROM '[0-9]+$') AS INTEGER)), 0) + 1 INTO v_n
  FROM facture WHERE numero_facture ~ ('^F-' || to_char(p_date,'YYYY') || '-[0-9]+$');
  INSERT INTO facture (numero_facture, date_emission, date_echeance, montant_ht, montant_tva, montant_ttc,
                       montant_restant, id_client, id_devis, id_utilisateur, type_document, type_facture,
                       pourcentage, ajustement_tva)
  VALUES ('F-' || to_char(p_date,'YYYY') || '-' || lpad(v_n::TEXT, 3, '0'), p_date, p_date + 30,
          v_ht, v_tva, v_ht + v_tva, v_ht + v_tva, d.id_client, p_devis, v_admin, 'facture', p_type,
          CASE WHEN p_type = 'acompte' THEN p_pct END, v_ajust)
  RETURNING id_facture INTO v_f;
  INSERT INTO ligne_facture (ordre, quantite, prix_unitaire, tva, description_personnalisee, id_facture, id_taux)
  VALUES (1, 1, v_ht, 21, v_lib, v_f, v_21);
  UPDATE facture SET statut_document = 'emise' WHERE id_facture = v_f;
  PERFORM comptabiliser_facture(v_f, v_admin);
  RETURN v_f;
END $$;

-- Facture d'achat (ou note de crédit d'achat si p_corrige est donné) à 21 %, comptabilisée
CREATE FUNCTION pg_temp.achat(p_fournisseur TEXT, p_numero TEXT, p_date DATE, p_ht NUMERIC, p_libelle TEXT,
                              p_corrige INTEGER DEFAULT NULL)
RETURNS INTEGER LANGUAGE plpgsql AS $$
DECLARE
  v_admin INTEGER := (SELECT id_utilisateur FROM utilisateur WHERE email = 'admin@omc.be');
  v_21    INTEGER := (SELECT id_taux FROM taux_tva WHERE regime = 'normal' AND taux = 21);
  v_a INTEGER;
BEGIN
  INSERT INTO facture_achat (numero_fournisseur, date_facture, date_echeance, format_recu,
                             montant_ht, tva_deductible, montant_ttc, id_fournisseur,
                             type_document, id_achat_corrige, motif)
  VALUES (p_numero, p_date, p_date + 30, 'pdf', p_ht, ROUND(p_ht * 0.21, 2), p_ht + ROUND(p_ht * 0.21, 2),
          (SELECT id_fournisseur FROM fournisseur WHERE nom = p_fournisseur),
          CASE WHEN p_corrige IS NULL THEN 'facture' ELSE 'note_credit' END, p_corrige,
          CASE WHEN p_corrige IS NULL THEN NULL ELSE p_libelle END)
  RETURNING id_facture_achat INTO v_a;
  INSERT INTO ligne_facture_achat (libelle, base_ht, pourcentage_deductible, id_taux, id_facture_achat)
  VALUES (p_libelle, p_ht, 100, v_21, v_a);
  PERFORM comptabiliser_achat(v_a, v_admin);
  RETURN v_a;
END $$;

-- Écriture manuelle validée (journaux OD et BAN), comme l'écran « Écritures » du comptable
CREATE FUNCTION pg_temp.ecriture(p_journal TEXT, p_date DATE, p_libelle TEXT,
                                 p_comptes TEXT[], p_debits NUMERIC[], p_credits NUMERIC[])
RETURNS INTEGER LANGUAGE plpgsql AS $$
DECLARE
  v_compta INTEGER := (SELECT id_utilisateur FROM utilisateur WHERE email = 'comptable@omc.be');
  v_id INTEGER;
BEGIN
  v_id := fn_nouvelle_ecriture(p_journal, p_date, p_libelle, v_compta);
  FOR i IN 1 .. array_length(p_comptes, 1) LOOP
    PERFORM fn_ajouter_ligne(v_id, p_comptes[i], p_debits[i], p_credits[i]);
  END LOOP;
  UPDATE ecriture SET statut = 'validee', id_utilisateur_validation = v_compta WHERE id_ecriture = v_id;
  RETURN v_id;
END $$;

DO $$
DECLARE
  v_compta   INTEGER := (SELECT id_utilisateur FROM utilisateur WHERE email = 'comptable@omc.be');
  v_dupont   INTEGER := (SELECT id_client FROM client WHERE email = 'jean.dupont@example.com');
  v_solarpro INTEGER := (SELECT id_client FROM client WHERE nom = 'SolarPro SRL');
  v_martin   INTEGER := (SELECT id_client FROM client WHERE email = 'sophie.martin@demo.be');
  v_lemaire  INTEGER := (SELECT id_client FROM client WHERE email = 'compta@boulangerie-lemaire.demo');
  v_d INTEGER; v_f INTEGER; v_a INTEGER;
BEGIN
  -- Financement et investissement
  PERFORM pg_temp.ecriture('BAN', DATE '2027-01-04', 'Apport en capital des associés',
    ARRAY['550','100'], ARRAY[30000,0]::NUMERIC[], ARRAY[0,30000]::NUMERIC[]);
  PERFORM pg_temp.ecriture('BAN', DATE '2027-02-01', 'Crédit d''investissement (banque) — 15 000 € sur 4 ans',
    ARRAY['550','173'], ARRAY[15000,0]::NUMERIC[], ARRAY[0,15000]::NUMERIC[]);
  PERFORM pg_temp.ecriture('BAN', DATE '2027-03-01', 'Camionnette d''occasion achetée à un particulier (sans TVA)',
    ARRAY['2410','550'], ARRAY[18000,0]::NUMERIC[], ARRAY[0,18000]::NUMERIC[]);

  -- Ventes
  -- Le scénario du prof attend 168 € de TVA au T1 2027 : aucune facture ni achat de ce jeu en janvier-mars
  v_d := pg_temp.devis(v_lemaire, DATE '2027-04-02', 8400, 'Installation photovoltaïque 24 panneaux');
  v_f := pg_temp.facturer(v_d, DATE '2027-04-02', 'acompte', 30);
  PERFORM enregistrer_paiement(v_f, DATE '2027-04-20', (SELECT montant_ttc FROM facture WHERE id_facture = v_f), 'virement', 'Lemaire acompte', v_compta);
  v_f := pg_temp.facturer(v_d, DATE '2027-05-20', 'solde', 100);
  PERFORM enregistrer_paiement(v_f, DATE '2027-06-10', (SELECT montant_ttc FROM facture WHERE id_facture = v_f), 'virement', 'Lemaire solde', v_compta);

  v_d := pg_temp.devis(v_dupont, DATE '2027-04-08', 3250, 'Batterie domestique 10 kWh');
  v_f := pg_temp.facturer(v_d, DATE '2027-04-08', 'solde', 100);
  PERFORM enregistrer_paiement(v_f, DATE '2027-04-30', (SELECT montant_ttc FROM facture WHERE id_facture = v_f), 'virement', 'Dupont batterie', v_compta);

  v_d := pg_temp.devis(v_solarpro, DATE '2027-06-15', 12600, 'Centrale solaire sur entrepôt');
  v_f := pg_temp.facturer(v_d, DATE '2027-06-15', 'acompte', 30);
  PERFORM enregistrer_paiement(v_f, DATE '2027-06-25', (SELECT montant_ttc FROM facture WHERE id_facture = v_f), 'virement', 'SolarPro acompte', v_compta);
  v_f := pg_temp.facturer(v_d, DATE '2027-09-10', 'solde', 100);
  PERFORM enregistrer_paiement(v_f, DATE '2027-10-05', 5000, 'virement', 'SolarPro solde (partiel)', v_compta);

  v_d := pg_temp.devis(v_martin, DATE '2027-07-22', 2180, 'Entretien et nettoyage des panneaux');
  v_f := pg_temp.facturer(v_d, DATE '2027-07-22', 'solde', 100);
  PERFORM enregistrer_paiement(v_f, DATE '2027-08-05', (SELECT montant_ttc FROM facture WHERE id_facture = v_f), 'virement', 'Martin entretien', v_compta);

  v_d := pg_temp.devis(v_lemaire, DATE '2027-10-05', 4900, 'Extension de l''installation');
  PERFORM pg_temp.facturer(v_d, DATE '2027-10-05', 'solde', 100);           -- non payée au 31/12

  v_d := pg_temp.devis(v_dupont, DATE '2027-11-18', 1450, 'Remplacement d''onduleur');
  PERFORM pg_temp.facturer(v_d, DATE '2027-11-18', 'solde', 100);           -- non payée au 31/12

  v_d := pg_temp.devis(v_solarpro, DATE '2027-12-10', 9800, 'Bornes de recharge pour la flotte');
  v_f := pg_temp.facturer(v_d, DATE '2027-12-10', 'acompte', 30);           -- travaux en 2028 : reste en 46
  PERFORM enregistrer_paiement(v_f, DATE '2027-12-20', (SELECT montant_ttc FROM facture WHERE id_facture = v_f), 'virement', 'SolarPro acompte bornes', v_compta);

  -- Achats, note de crédit d'achat et paiements fournisseurs
  PERFORM pg_temp.achat('SolarParts NV', 'SP-2027-0402', DATE '2027-04-02', 5200, 'Panneaux et fixations');
  PERFORM pg_temp.ecriture('BAN', DATE '2027-04-30', 'Paiement SolarParts SP-2027-0402',
    ARRAY['440','550'], ARRAY[6292,0]::NUMERIC[], ARRAY[0,6292]::NUMERIC[]);
  v_a := pg_temp.achat('SolarParts NV', 'SP-2027-0601', DATE '2027-06-01', 7400, 'Onduleurs et câblage');
  PERFORM pg_temp.achat('SolarParts NV', 'SP-NC-2027-0610', DATE '2027-06-10', 400, 'Onduleur défectueux repris', v_a);
  PERFORM pg_temp.ecriture('BAN', DATE '2027-06-30', 'Paiement SolarParts SP-2027-0601 moins la note de crédit',
    ARRAY['440','550'], ARRAY[8470,0]::NUMERIC[], ARRAY[0,8470]::NUMERIC[]);
  PERFORM pg_temp.achat('SolarParts NV', 'SP-2027-0915', DATE '2027-09-15', 3100, 'Bornes de recharge');      -- non payée
  PERFORM pg_temp.achat('Brico Peintures SA', 'BP-2027-1120', DATE '2027-11-20', 450, 'Matériel d''étanchéité'); -- non payée

  -- Loyer de l'entrepôt (exempté de TVA) et mensualités du crédit (capital 173 + intérêts 650)
  PERFORM pg_temp.ecriture('BAN', d, 'Loyer entrepôt (trimestre)',
    ARRAY['610','550'], ARRAY[1500,0]::NUMERIC[], ARRAY[0,1500]::NUMERIC[])
  FROM unnest(ARRAY[DATE '2027-01-05', DATE '2027-04-05', DATE '2027-07-05', DATE '2027-10-05']) AS d;
  PERFORM pg_temp.ecriture('BAN', x.d, 'Mensualité du crédit (trimestre)',
    ARRAY['173','650','550'], ARRAY[900, x.i, 0]::NUMERIC[], ARRAY[0, 0, 900 + x.i]::NUMERIC[])
  FROM (VALUES (DATE '2027-03-31', 110), (DATE '2027-06-30', 95), (DATE '2027-09-30', 80), (DATE '2027-12-31', 65)) AS x(d, i);

  -- Inventaire : amortissement de la camionnette (18 000 € sur 5 ans, 10 mois en 2027)
  PERFORM pg_temp.ecriture('OD', DATE '2027-12-31', 'Amortissement camionnette 2027 (18 000 / 5 × 10/12)',
    ARRAY['6302','2419'], ARRAY[3000,0]::NUMERIC[], ARRAY[0,3000]::NUMERIC[]);
END $$;

COMMIT;
