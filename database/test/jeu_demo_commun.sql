-- =============================================================================
-- JEU DE DÉMO COMMUN (étape 4) — un seul jeu pour toutes les parties
-- Chargé après etape5_donnees_demo.sql (les FACT-DEMO restent en brouillon :
-- elles servent aux essais PEPPOL R1-R8 et ne sont pas comptabilisées).
-- Les documents passent par les mêmes règles que l'application, aucun trigger désactivé.
-- Résultats attendus :
--   T3 2026 : TVA due 525,00 − déductible 315,00 = 210,00 à payer
--   T4 2026 : TVA due 385,50 − déductible  10,50 = 375,00 à payer
--   Balance : débit = crédit ; bilan équilibré au 31/12/2026
-- =============================================================================
BEGIN;

INSERT INTO fournisseur (nom, adresse, email, numero_entreprise, numero_tva)
VALUES ('PV Distribution SA', 'Rue du Soleil 8, 1400 Nivelles', 'factures@pvdistribution.demo',
        '0412345614', 'BE0412345614'),
       ('Station Total Uccle', 'Chaussée d''Alsemberg 900, 1180 Uccle', NULL, NULL, NULL);

CREATE FUNCTION pg_temp.demo_vente(p_client INTEGER, p_date DATE, p_lignes JSONB)
RETURNS INTEGER LANGUAGE plpgsql AS $$
DECLARE
  v_admin   INTEGER := (SELECT id_utilisateur FROM utilisateur WHERE email = 'admin@omc.be');
  v_devis   INTEGER; v_facture INTEGER; v_n INTEGER;
  v_ht NUMERIC; v_tva NUMERIC; l JSONB; i INTEGER := 0;
BEGIN
  SELECT COALESCE(MAX(CAST(SUBSTRING(numero_devis FROM '[0-9]+$') AS INTEGER)), 0) + 1 INTO v_n
  FROM devis WHERE numero_devis ~ ('^DEV-' || to_char(p_date,'YYYY') || '-[0-9]+$');
  INSERT INTO devis (numero_devis, date_creation, date_validite, statut, id_client, id_utilisateur)
  VALUES ('DEV-' || to_char(p_date,'YYYY') || '-' || lpad(v_n::TEXT, 4, '0'),
          p_date - 10, p_date + 20, 'brouillon', p_client, v_admin)
  RETURNING id_devis INTO v_devis;
  FOR l IN SELECT * FROM jsonb_array_elements(p_lignes) LOOP
    i := i + 1;
    INSERT INTO ligne_devis (ordre, quantite, prix_unitaire, tva, description_personnalisee, id_devis)
    VALUES (i, (l->>'qte')::NUMERIC, (l->>'prix')::NUMERIC, (l->>'tva')::NUMERIC, l->>'libelle', v_devis);
  END LOOP;
  SELECT COALESCE(SUM(base),0), COALESCE(SUM(ROUND(base * taux / 100, 2)),0) INTO v_ht, v_tva
  FROM (SELECT t.taux, SUM(ld.total_ligne) AS base FROM ligne_devis ld
        JOIN taux_tva t ON t.id_taux = ld.id_taux WHERE ld.id_devis = v_devis
        GROUP BY ld.id_taux, t.taux) x;
  UPDATE devis SET montant_ht = v_ht, montant_tva = v_tva, montant_ttc = v_ht + v_tva
  WHERE id_devis = v_devis;
  UPDATE devis SET statut = 'accepte', date_acceptation = p_date - 3 WHERE id_devis = v_devis;
  SELECT COALESCE(MAX(CAST(SUBSTRING(numero_facture FROM '[0-9]+$') AS INTEGER)), 0) + 1 INTO v_n
  FROM facture WHERE numero_facture ~ ('^FACT-' || to_char(p_date,'YYYY') || '-[0-9]+$');
  INSERT INTO facture (numero_facture, date_emission, date_echeance, montant_ht, montant_tva, montant_ttc,
                       montant_restant, id_client, id_devis, id_utilisateur, type_document, type_facture)
  VALUES ('FACT-' || to_char(p_date,'YYYY') || '-' || lpad(v_n::TEXT, 4, '0'), p_date, p_date + 30,
          v_ht, v_tva, v_ht + v_tva, v_ht + v_tva, p_client, v_devis, v_admin, 'facture', 'solde')
  RETURNING id_facture INTO v_facture;
  INSERT INTO ligne_facture (ordre, quantite, prix_unitaire, tva, description_personnalisee,
                             id_facture, intitule, id_taux)
  SELECT ordre, quantite, prix_unitaire, tva, description_personnalisee, v_facture, intitule, id_taux
  FROM ligne_devis WHERE id_devis = v_devis;
  UPDATE facture SET statut_document = 'emise' WHERE id_facture = v_facture;
  PERFORM comptabiliser_facture(v_facture, v_admin);
  RETURN v_facture;
END $$;

DO $$
DECLARE
  v_solarpro INTEGER := (SELECT id_client FROM client WHERE nom = 'SolarPro SRL');
  v_martin   INTEGER := (SELECT id_client FROM client WHERE nom = 'Martin' AND prenom = 'Sophie');
  v_dupont   INTEGER := (SELECT id_client FROM client WHERE email = 'jean.dupont@example.com');
  v_admin    INTEGER := (SELECT id_utilisateur FROM utilisateur WHERE email = 'admin@omc.be');
  v_f1 INTEGER; v_nc INTEGER;
BEGIN
  v_f1 := pg_temp.demo_vente(v_solarpro, DATE '2026-09-05',
    '[{"libelle":"Panneau photovoltaïque 400 Wc","qte":10,"prix":250,"tva":21}]');
  PERFORM pg_temp.demo_vente(v_martin, DATE '2026-10-15',
    '[{"libelle":"Installation 12 panneaux (habitation > 10 ans)","qte":1,"prix":4000,"tva":6}]');
  PERFORM pg_temp.demo_vente(v_dupont, DATE '2026-11-12',
    '[{"libelle":"Batterie de stockage 5 kWh","qte":1,"prix":800,"tva":21},
      {"libelle":"Pose et raccordement (habitation > 10 ans)","qte":1,"prix":500,"tva":6}]');
  INSERT INTO facture (numero_facture, date_emission, date_echeance, montant_ht, montant_tva, montant_ttc,
                       montant_restant, id_client, id_utilisateur, type_document, id_facture_corrigee, motif)
  VALUES ('NC-2026-0001', DATE '2026-11-20', DATE '2026-11-20', 250, 52.50, 302.50, 0,
          v_solarpro, v_admin, 'note_credit', v_f1, 'Panneau défectueux repris')
  RETURNING id_facture INTO v_nc;
  INSERT INTO ligne_facture (ordre, quantite, prix_unitaire, tva, description_personnalisee, id_facture)
  VALUES (1, 1, 250, 21, 'Reprise panneau défectueux (FACT-2026-0001)', v_nc);
  UPDATE facture SET statut_document = 'emise' WHERE id_facture = v_nc;
  PERFORM comptabiliser_facture(v_nc, v_admin);
END $$;

DO $$
DECLARE
  v_admin INTEGER := (SELECT id_utilisateur FROM utilisateur WHERE email = 'admin@omc.be');
  v_21    INTEGER := (SELECT id_taux FROM taux_tva WHERE regime = 'normal' AND taux = 21);
  v_a INTEGER;
BEGIN
  INSERT INTO facture_achat (numero_fournisseur, date_facture, date_echeance, format_recu,
                             montant_ht, tva_deductible, montant_ttc, id_fournisseur)
  VALUES ('PVD-2026-0458', DATE '2026-09-10', DATE '2026-10-10', 'peppol', 1500, 315, 1815,
          (SELECT id_fournisseur FROM fournisseur WHERE nom = 'PV Distribution SA'))
  RETURNING id_facture_achat INTO v_a;
  INSERT INTO ligne_facture_achat (libelle, base_ht, pourcentage_deductible, id_taux, id_facture_achat)
  VALUES ('Panneaux et onduleurs (stock)', 1500, 100, v_21, v_a);
  PERFORM comptabiliser_achat(v_a, v_admin);
  INSERT INTO facture_achat (numero_fournisseur, date_facture, format_recu,
                             montant_ht, tva_deductible, montant_ttc, id_fournisseur)
  VALUES ('TICKET-88213', DATE '2026-10-05', 'papier', 100, 10.50, 121,
          (SELECT id_fournisseur FROM fournisseur WHERE nom = 'Station Total Uccle'))
  RETURNING id_facture_achat INTO v_a;
  INSERT INTO ligne_facture_achat (libelle, base_ht, pourcentage_deductible, id_taux, id_facture_achat)
  VALUES ('Carburant camionnette (usage mixte)', 100, 50, v_21, v_a);
  PERFORM comptabiliser_achat(v_a, v_admin);
END $$;

COMMIT;
