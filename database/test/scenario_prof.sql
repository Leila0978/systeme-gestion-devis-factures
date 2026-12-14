-- =============================================================================
-- SCÉNARIO DU PROF (jeu de démo officiel, consignes du 10/12)
-- -----------------------------------------------------------------------------
-- Les pièces passent par les mêmes règles que l'application (aucun contrôle de
-- la base n'est désactivé) : devis accepté → facture → écriture ; achat → écriture ;
-- note de crédit liée → écriture inverse ; paiement → écriture de banque.
--
-- Date        Pièce                                         Résultat attendu
-- 30/09/2026  F-2026-001 acompte 10 % d'un devis de 1 000 € VEN 121 € ; TVA due 21 € au T3
-- 30/09/2026  Achat de peinture 200 + 42                    ACH 242 € ; TVA déductible 42 € au T3
-- 05/10/2026  NC-2026-001 : 20 + 4,20, liée à F-2026-001    −4,20 € de TVA au T4 ; F-2026-001 reste à 121 €
-- 31/12/2026  Bilan                                         créance client 121 − 24,20 = 96,80 €
-- 15/01/2027  Paiement de 96,80 €                           BAN 550 D / 400 C ; bilan au 31/12/2026 inchangé
-- 10/02/2027  F-2027-001 : vente 1 000 + 210                TVA T1 2027 = 210 − 42 = 168 €
-- 15/02/2027  Achat 200 + 42
-- =============================================================================
BEGIN;

INSERT INTO fournisseur (nom, adresse, email, numero_entreprise, numero_tva)
VALUES ('Brico Peintures SA', 'Rue des Couleurs 5, 1070 Anderlecht', 'factures@bricopeintures.demo',
        '0412345614', 'BE0412345614');

-- Une vente complète : devis accepté → facture (acompte ou solde) → lignes → émission → écriture
CREATE FUNCTION pg_temp.vente(p_client INTEGER, p_date DATE, p_ht_devis NUMERIC,
                              p_type TEXT, p_pct NUMERIC, p_libelle TEXT)
RETURNS INTEGER LANGUAGE plpgsql AS $$
DECLARE
  v_admin INTEGER := (SELECT id_utilisateur FROM utilisateur WHERE email = 'admin@omc.be');
  v_21    INTEGER := (SELECT id_taux FROM taux_tva WHERE regime = 'normal' AND taux = 21);
  v_devis INTEGER; v_facture INTEGER; v_n INTEGER; v_ht NUMERIC;
BEGIN
  SELECT COALESCE(MAX(CAST(SUBSTRING(numero_devis FROM '[0-9]+$') AS INTEGER)), 0) + 1 INTO v_n
  FROM devis WHERE numero_devis ~ ('^DEV-' || to_char(p_date,'YYYY') || '-[0-9]+$');
  INSERT INTO devis (numero_devis, date_creation, date_validite, statut, id_client, id_utilisateur,
                     montant_ht, montant_tva, montant_ttc)
  VALUES ('DEV-' || to_char(p_date,'YYYY') || '-' || lpad(v_n::TEXT, 4, '0'), p_date - 10, p_date + 20,
          'brouillon', p_client, v_admin, p_ht_devis, ROUND(p_ht_devis * 0.21, 2), p_ht_devis + ROUND(p_ht_devis * 0.21, 2))
  RETURNING id_devis INTO v_devis;
  INSERT INTO ligne_devis (ordre, quantite, prix_unitaire, tva, description_personnalisee, id_devis, id_taux)
  VALUES (1, 1, p_ht_devis, 21, p_libelle, v_devis, v_21);
  UPDATE devis SET statut = 'accepte', date_acceptation = p_date - 5 WHERE id_devis = v_devis;

  v_ht := ROUND(p_ht_devis * p_pct / 100, 2);
  SELECT COALESCE(MAX(CAST(SUBSTRING(numero_facture FROM '[0-9]+$') AS INTEGER)), 0) + 1 INTO v_n
  FROM facture WHERE numero_facture ~ ('^F-' || to_char(p_date,'YYYY') || '-[0-9]+$');
  INSERT INTO facture (numero_facture, date_emission, date_echeance, montant_ht, montant_tva, montant_ttc,
                       montant_restant, id_client, id_devis, id_utilisateur, type_document, type_facture, pourcentage)
  VALUES ('F-' || to_char(p_date,'YYYY') || '-' || lpad(v_n::TEXT, 3, '0'), p_date, p_date + 30,
          v_ht, ROUND(v_ht * 0.21, 2), v_ht + ROUND(v_ht * 0.21, 2), v_ht + ROUND(v_ht * 0.21, 2),
          p_client, v_devis, v_admin, 'facture', p_type, CASE WHEN p_type = 'acompte' THEN p_pct END)
  RETURNING id_facture INTO v_facture;
  INSERT INTO ligne_facture (ordre, quantite, prix_unitaire, tva, description_personnalisee, id_facture, id_taux)
  VALUES (1, 1, v_ht, 21,
          CASE WHEN p_type = 'acompte' THEN 'Acompte ' || p_pct || ' % — ' || p_libelle ELSE p_libelle END,
          v_facture, v_21);
  UPDATE facture SET statut_document = 'emise' WHERE id_facture = v_facture;
  PERFORM comptabiliser_facture(v_facture, v_admin);
  RETURN v_facture;
END $$;

-- Un achat : facture du fournisseur → écriture ACH (601 / 411 / 440)
CREATE FUNCTION pg_temp.achat(p_numero TEXT, p_date DATE, p_ht NUMERIC, p_libelle TEXT)
RETURNS INTEGER LANGUAGE plpgsql AS $$
DECLARE
  v_admin INTEGER := (SELECT id_utilisateur FROM utilisateur WHERE email = 'admin@omc.be');
  v_21    INTEGER := (SELECT id_taux FROM taux_tva WHERE regime = 'normal' AND taux = 21);
  v_a INTEGER;
BEGIN
  INSERT INTO facture_achat (numero_fournisseur, date_facture, date_echeance, format_recu,
                             montant_ht, tva_deductible, montant_ttc, id_fournisseur)
  VALUES (p_numero, p_date, p_date + 30, 'papier', p_ht, ROUND(p_ht * 0.21, 2), p_ht + ROUND(p_ht * 0.21, 2),
          (SELECT id_fournisseur FROM fournisseur WHERE nom = 'Brico Peintures SA'))
  RETURNING id_facture_achat INTO v_a;
  INSERT INTO ligne_facture_achat (libelle, base_ht, pourcentage_deductible, id_taux, id_facture_achat)
  VALUES (p_libelle, p_ht, 100, v_21, v_a);
  PERFORM comptabiliser_achat(v_a, v_admin);
  RETURN v_a;
END $$;

DO $$
DECLARE
  v_client   INTEGER := (SELECT id_client FROM client WHERE email = 'jean.dupont@example.com');
  v_solarpro INTEGER := (SELECT id_client FROM client WHERE nom = 'SolarPro SRL');
  v_admin    INTEGER := (SELECT id_utilisateur FROM utilisateur WHERE email = 'admin@omc.be');
  v_compta   INTEGER := (SELECT id_utilisateur FROM utilisateur WHERE email = 'comptable@omc.be');
  v_f1 INTEGER; v_nc INTEGER;
BEGIN
  -- 30/09/2026 : acompte de 10 % sur un devis de 1 000 € HTVA → F-2026-001 (100 + 21 = 121 €)
  v_f1 := pg_temp.vente(v_client, DATE '2026-09-30', 1000, 'acompte', 10, 'Installation de 4 panneaux solaires');

  -- 30/09/2026 : achat de peinture 200 + 42 = 242 €
  PERFORM pg_temp.achat('BP-2026-0930', DATE '2026-09-30', 200, 'Peinture pour supports de panneaux');

  -- 05/10/2026 : NC-2026-001, 20 + 4,20 = 24,20 €, liée à F-2026-001
  INSERT INTO facture (numero_facture, date_emission, date_echeance, montant_ht, montant_tva, montant_ttc,
                       montant_restant, id_client, id_utilisateur, type_document, id_facture_corrigee, motif)
  VALUES ('NC-2026-001', DATE '2026-10-05', DATE '2026-10-05', 20, 4.20, 24.20, 0,
          v_client, v_admin, 'note_credit', v_f1, 'Geste commercial : retard de livraison')
  RETURNING id_facture INTO v_nc;
  INSERT INTO ligne_facture (ordre, quantite, prix_unitaire, tva, description_personnalisee, id_facture)
  VALUES (1, 1, 20, 21, 'Correction de F-2026-001 : geste commercial', v_nc);
  UPDATE facture SET statut_document = 'emise' WHERE id_facture = v_nc;
  PERFORM comptabiliser_facture(v_nc, v_admin);
  -- La facture d'origine reste à 121 € TVAC ; seul le reste à payer diminue (121 − 24,20 = 96,80 €)
  UPDATE facture SET montant_restant = montant_restant - 24.20 WHERE id_facture = v_f1;

  -- 15/01/2027 : paiement de 96,80 €, confirmé à la main par le comptable
  PERFORM enregistrer_paiement(v_f1, DATE '2027-01-15', 96.80, 'virement', 'Virement Dupont 15/01', v_compta);

  -- Février 2027 : vente 1 000 + 210 (facture de solde) et achat 200 + 42 → TVA T1 2027 = 168 €
  PERFORM pg_temp.vente(v_solarpro, DATE '2027-02-10', 1000, 'solde', 100, 'Onduleur et mise en service');
  PERFORM pg_temp.achat('BP-2027-0215', DATE '2027-02-15', 200, 'Peinture pour supports de panneaux');
END $$;

COMMIT;
