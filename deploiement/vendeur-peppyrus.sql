-- =====================================================================
-- Vendeur et client de test pour Peppyrus (plateforme de test fournie)
-- ---------------------------------------------------------------------
-- 1. Le vendeur des factures PEPPOL devient le participant enregistré sur
--    customer.test.peppyrus.be : 0208:0797018019 (n° d'entreprise 0797018019).
-- 2. Ajoute le client professionnel « Anneessens Réception test », qui porte
--    le même participant : une facture qui lui est envoyée arrive dans la
--    boîte de réception du portail Peppyrus (envoi et réception testés).
-- Lancé automatiquement par install-mac.sh et deploiement/charger-base-en-ligne.sh,
-- après database/migrations/etape5_peppol.sql. Peut être relancé sans doublon.
-- =====================================================================
BEGIN;

-- 1. Vendeur : seuls les identifiants changent (adresse, IBAN, e-mail gardés)
UPDATE societe SET
    numero_entreprise = '0797018019',
    numero_tva        = 'BE0797018019',
    modifie_le        = NOW()
WHERE id_societe = (SELECT MIN(id_societe) FROM societe);

-- 2. Client de réception Peppyrus
INSERT INTO client (nom, prenom, email, adresse, ville, code_postal, pays, numero_tva, type_client)
VALUES ('Anneessens Réception test', NULL, 'reception.peppyrus@anneessens-demo.be',
        'Place Anneessens 11', 'Bruxelles', '1000', 'Belgique', 'BE0797018019', 'professionnel')
ON CONFLICT (email) DO NOTHING;

COMMIT;
