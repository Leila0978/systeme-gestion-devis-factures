-- Questions Business : requêtes sur le schéma actuel de la base (omc_integ).
-- Une note de crédit compte en négatif dans les montants (CA, TVA).

-- Question 1 : Trouver tous les clients ayant une adresse dans la ville de "Bruxelles" ou "Ixelles" et dont le code postal est supérieur à 1000.

SELECT id_client, nom, prenom, ville, code_postal
FROM client
WHERE ville IN ('Bruxelles', 'Ixelles')
  AND code_postal ~ '^[0-9]+$'
  AND CAST(code_postal AS INTEGER) > 1000;


-- Question 2 : Afficher la somme des montants de tous les paiements groupés par mode de paiement.

SELECT mode_paiement, SUM(montant) AS total_paiement
FROM paiement
GROUP BY mode_paiement
HAVING SUM(montant) > 500;


-- Question 3 : Récupérer la liste des devis avec les informations du client associé (nom, prénom).

SELECT devis.id_devis, devis.numero_devis, devis.date_creation, client.nom, client.prenom
FROM devis
INNER JOIN client ON devis.id_client = client.id_client
ORDER BY devis.date_creation DESC;


-- Question 4 : Afficher tous les clients, même ceux qui n'ont pas de devis associé.
-- (La table « projet » n'existe plus : la jointure externe se fait maintenant client -> devis.)

SELECT client.id_client, client.nom, client.prenom, devis.numero_devis, devis.statut
FROM client
LEFT JOIN devis ON client.id_client = devis.id_client
ORDER BY client.id_client, devis.numero_devis;


-- Question 5 : Identifier les factures en retard de paiement, avec le montant restant dû, avec une limite de 5 factures.

SELECT id_facture, numero_facture, date_echeance, montant_restant
FROM facture
WHERE type_document = 'facture'
  AND statut_document = 'emise'
  AND date_echeance < NOW()
  AND montant_restant > 0
ORDER BY date_echeance ASC
LIMIT 5;


-- Question 6 (comptable) : Chiffre d'affaires hors TVA par mois (factures émises moins notes de crédit).

SELECT TO_CHAR(date_emission, 'YYYY-MM') AS mois,
       SUM(CASE WHEN type_document = 'note_credit' THEN -montant_ht ELSE montant_ht END) AS chiffre_affaires_ht
FROM facture
WHERE statut_document = 'emise'
GROUP BY TO_CHAR(date_emission, 'YYYY-MM')
ORDER BY mois;


-- Question 7 (comptable) : TVA à payer par trimestre = TVA des ventes (moins notes de crédit) moins TVA déductible des achats.

WITH ventes AS (
    SELECT DATE_TRUNC('quarter', date_emission) AS trimestre,
           SUM(CASE WHEN type_document = 'note_credit' THEN -montant_tva ELSE montant_tva END) AS tva_due
    FROM facture
    WHERE statut_document = 'emise'
    GROUP BY 1
),
achats AS (
    SELECT DATE_TRUNC('quarter', date_facture) AS trimestre,
           SUM(tva_deductible) AS tva_deductible
    FROM facture_achat
    GROUP BY 1
)
SELECT TO_CHAR(COALESCE(v.trimestre, a.trimestre), 'YYYY "T"Q') AS trimestre,
       COALESCE(v.tva_due, 0)        AS tva_due,
       COALESCE(a.tva_deductible, 0) AS tva_deductible,
       COALESCE(v.tva_due, 0) - COALESCE(a.tva_deductible, 0) AS tva_a_payer
FROM ventes v
FULL JOIN achats a ON a.trimestre = v.trimestre
ORDER BY COALESCE(v.trimestre, a.trimestre);


-- Question 8 (comptable) : Clients débiteurs (qui doivent encore de l'argent), du plus gros montant au plus petit.

SELECT client.id_client, client.nom, client.prenom,
       COUNT(*) AS factures_ouvertes,
       SUM(facture.montant_restant) AS total_du
FROM facture
INNER JOIN client ON client.id_client = facture.id_client
WHERE facture.type_document = 'facture'
  AND facture.statut_document = 'emise'
  AND facture.montant_restant > 0
GROUP BY client.id_client, client.nom, client.prenom
ORDER BY total_du DESC;
