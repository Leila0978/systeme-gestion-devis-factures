-- =====================================================================
-- partie2_requetes.sql — Partie 2 : les requêtes de consultation et de contrôle
-- Sur la base du projet (schema.sql + scripts b2_*), après test/scenario_prof.sql.
-- Chaque requête est précédée de sa phrase en français.
-- Les dates et numéros sont des exemples : dans l'application, le serveur les
-- passe comme paramètres (requêtes paramétrées).
-- Lecture seule : ce fichier ne modifie rien.
-- =====================================================================

-- Q1. Pour l'écriture de la facture F-2026-001 : compter ses lignes et calculer
--     le total des débits et le total des crédits (règle : >= 2 lignes, débit = crédit).
SELECT COUNT(*) AS nombre_lignes, SUM(ligne_ecriture.debit) AS total_debit, SUM(ligne_ecriture.credit) AS total_credit
FROM ligne_ecriture
INNER JOIN ecriture ON ecriture.id_ecriture = ligne_ecriture.id_ecriture
INNER JOIN facture ON facture.id_facture = ecriture.id_facture
WHERE facture.numero_facture = 'F-2026-001';

-- Q2. Le journal des ventes : les écritures de vente validées, dans l'ordre des dates.
SELECT ecriture.date_ecriture, ecriture.numero, ecriture.libelle,
       compte_comptable.numero AS compte, ligne_ecriture.debit, ligne_ecriture.credit
FROM ecriture
INNER JOIN journal ON journal.id_journal = ecriture.id_journal
INNER JOIN ligne_ecriture ON ligne_ecriture.id_ecriture = ecriture.id_ecriture
INNER JOIN compte_comptable ON compte_comptable.id_compte = ligne_ecriture.id_compte
WHERE journal.code = 'VEN' AND ecriture.statut = 'validee'
ORDER BY ecriture.date_ecriture, ecriture.numero, ligne_ecriture.debit DESC;

-- Q3. Retrouver l'écriture d'une facture à partir de son numéro
--     (« où est l'écriture de cette facture ? »).
SELECT facture.numero_facture, ecriture.numero, ecriture.date_ecriture,
       compte_comptable.numero AS compte, ligne_ecriture.debit, ligne_ecriture.credit
FROM facture
INNER JOIN ecriture ON ecriture.id_facture = facture.id_facture
INNER JOIN ligne_ecriture ON ligne_ecriture.id_ecriture = ecriture.id_ecriture
INNER JOIN compte_comptable ON compte_comptable.id_compte = ligne_ecriture.id_compte
WHERE facture.numero_facture = 'F-2026-001';

-- Q4. Contrôle : les écritures dont le total des débits n'est pas égal au total
--     des crédits. Attendu pour les écritures validées : aucune ligne.
SELECT ecriture.numero, ecriture.statut,
       SUM(ligne_ecriture.debit) AS total_debit, SUM(ligne_ecriture.credit) AS total_credit
FROM ecriture
INNER JOIN ligne_ecriture ON ligne_ecriture.id_ecriture = ecriture.id_ecriture
GROUP BY ecriture.numero, ecriture.statut
HAVING SUM(ligne_ecriture.debit) <> SUM(ligne_ecriture.credit);

-- Q5. Chaque note de crédit avec la facture qu'elle corrige.
SELECT note.numero_facture AS note_de_credit, CAST(note.date_emission AS DATE) AS date_note,
       note.montant_ttc, origine.numero_facture AS facture_corrigee
FROM facture AS note
INNER JOIN facture AS origine ON note.id_facture_corrigee = origine.id_facture
WHERE note.type_document = 'note_credit'
ORDER BY note.date_emission;

-- Q6. Les factures payées, avec la date, le montant et l'écriture du paiement.
SELECT facture.numero_facture, CAST(paiement.date_paiement AS DATE) AS date_paiement,
       paiement.montant, ecriture.numero AS ecriture_banque
FROM paiement
INNER JOIN facture ON facture.id_facture = paiement.id_facture
LEFT JOIN ecriture ON ecriture.id_ecriture = paiement.id_ecriture
ORDER BY paiement.date_paiement;

-- Q7. Ce que les clients doivent à une date (compte 400), avec seulement les
--     écritures validées datées jusqu'à cette date. Attendu : 96,80 au 31/12/2026.
SELECT SUM(ligne_ecriture.debit) - SUM(ligne_ecriture.credit) AS creance_clients
FROM ligne_ecriture
INNER JOIN ecriture ON ecriture.id_ecriture = ligne_ecriture.id_ecriture
INNER JOIN compte_comptable ON compte_comptable.id_compte = ligne_ecriture.id_compte
WHERE compte_comptable.numero = '400'
  AND ecriture.statut = 'validee'
  AND ecriture.date_ecriture <= '2026-12-31';

-- Q8. La balance d'une période : pour chaque compte, total débit, total crédit
--     et solde (débit - crédit), à partir des écritures validées.
SELECT compte_comptable.numero, compte_comptable.libelle,
       SUM(ligne_ecriture.debit) AS total_debit,
       SUM(ligne_ecriture.credit) AS total_credit,
       SUM(ligne_ecriture.debit) - SUM(ligne_ecriture.credit) AS solde
FROM ligne_ecriture
INNER JOIN ecriture ON ecriture.id_ecriture = ligne_ecriture.id_ecriture
INNER JOIN compte_comptable ON compte_comptable.id_compte = ligne_ecriture.id_compte
WHERE ecriture.statut = 'validee'
  AND ecriture.date_ecriture BETWEEN '2026-01-01' AND '2026-12-31'
GROUP BY compte_comptable.numero, compte_comptable.libelle
ORDER BY compte_comptable.numero;

-- Q9. Contrôle de la balance : le total de tous les débits doit être égal au
--     total de tous les crédits.
SELECT SUM(ligne_ecriture.debit) AS total_debit, SUM(ligne_ecriture.credit) AS total_credit
FROM ligne_ecriture
INNER JOIN ecriture ON ecriture.id_ecriture = ligne_ecriture.id_ecriture
WHERE ecriture.statut = 'validee';

-- Q10. TVA à payer moins TVA à récupérer sur un trimestre (comptes 451 et 411) :
--      total crédit - total débit. Attendu : T1 2027 = 168,00.
SELECT SUM(ligne_ecriture.credit) - SUM(ligne_ecriture.debit) AS tva_a_payer
FROM ligne_ecriture
INNER JOIN ecriture ON ecriture.id_ecriture = ligne_ecriture.id_ecriture
INNER JOIN compte_comptable ON compte_comptable.id_compte = ligne_ecriture.id_compte
WHERE compte_comptable.numero IN ('451', '411')
  AND ecriture.statut = 'validee'
  AND ecriture.date_ecriture BETWEEN '2027-01-01' AND '2027-03-31';

-- Q11. Le grand livre du compte 400 : tous ses mouvements, dans l'ordre des dates.
SELECT ecriture.date_ecriture, ecriture.numero, ecriture.libelle,
       ligne_ecriture.debit, ligne_ecriture.credit
FROM ligne_ecriture
INNER JOIN ecriture ON ecriture.id_ecriture = ligne_ecriture.id_ecriture
INNER JOIN compte_comptable ON compte_comptable.id_compte = ligne_ecriture.id_compte
WHERE compte_comptable.numero = '400' AND ecriture.statut = 'validee'
ORDER BY ecriture.date_ecriture;

-- Q12. Une facture est-elle déjà comptabilisée ? (une pièce = une écriture ;
--      la base le garantit aussi par la contrainte UNIQUE sur ecriture.id_facture)
SELECT COUNT(*) AS nombre_ecritures FROM ecriture
WHERE id_facture = (SELECT id_facture FROM facture WHERE numero_facture = 'F-2026-001');

-- Q13. Avant de facturer : le devis est-il accepté ?
SELECT numero_devis, statut, date_acceptation FROM devis WHERE numero_devis = 'DEV-2026-0001';

-- Q14. Le dernier numéro de pièce du journal des ventes pour 2026
--      (la base calcule le suivant à la création de l'écriture).
SELECT MAX(ecriture.numero) AS dernier_numero
FROM ecriture
INNER JOIN journal ON journal.id_journal = ecriture.id_journal
WHERE journal.code = 'VEN' AND ecriture.date_ecriture BETWEEN '2026-01-01' AND '2026-12-31';

-- Q15. Le total HTVA des avenants acceptés d'un devis (à ajouter au total du devis).
--      Le devis lui-même ne change pas.
SELECT SUM(ligne_avenant.quantite * ligne_avenant.prix_unitaire) AS total_avenants_htva
FROM avenant
INNER JOIN ligne_avenant ON ligne_avenant.id_avenant = avenant.id_avenant
WHERE avenant.id_devis = (SELECT id_devis FROM devis WHERE numero_devis = 'DEV-2026-0001')
  AND avenant.statut = 'accepte';

-- Q16. Reprise Excel (A.2.4) : retrouver le client d'une ligne du fichier par son
--      numéro d'entreprise. Aucun résultat : le client est signalé, pas créé.
SELECT id_client, nom, prenom FROM client WHERE numero_entreprise = '0876543270';

-- Q17. Reprise Excel (A.2.4) : les lignes de facture dont le taux de TVA n'est pas
--      un taux belge (0, 6, 12 ou 21 %). Elles sont listées, jamais corrigées en silence.
SELECT ligne_facture.id_ligne_facture, ligne_facture.intitule, taux_tva.taux
FROM ligne_facture
INNER JOIN taux_tva ON taux_tva.id_taux = ligne_facture.id_taux
WHERE taux_tva.taux NOT IN (0, 6, 12, 21);
