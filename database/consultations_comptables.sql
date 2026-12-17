-- B.4.1 : Consultation des journaux comptables

CREATE OR REPLACE VIEW v_journaux AS
SELECT
    j.code AS journal,
    e.id_ecriture,
    e.numero AS numero_ecriture,
    e.date_ecriture,
    e.libelle,
    p.id_exercice,
    l.id_ligne_ecriture,
    c.numero AS numero_compte,
    c.libelle AS nom_compte,
    l.debit,
    l.credit
FROM ecriture e
JOIN journal j ON e.id_journal = j.id_journal
JOIN ligne_ecriture l ON e.id_ecriture = l.id_ecriture
JOIN compte_comptable c ON l.id_compte = c.id_compte
JOIN periode p ON e.id_periode = p.id_periode
WHERE e.statut = 'validee';

-- B.4.1 : Consultation du grand livre

-- B.4.1 : Consultation du grand livre
-- Les comptes de bilan conservent leurs soldes antérieurs.
-- Les comptes de charges et produits repartent à chaque exercice.

CREATE OR REPLACE VIEW v_grand_livre AS
SELECT
    j.id_exercice,
    j.numero_compte,
    j.nom_compte,
    j.date_ecriture,
    j.numero_ecriture,
    j.libelle,
    j.debit,
    j.credit,
    SUM(j.debit - j.credit) OVER (
        PARTITION BY
            j.numero_compte,
            CASE
                WHEN c.type::text IN ('actif', 'passif')
                THEN 0
                ELSE j.id_exercice
            END
        ORDER BY j.date_ecriture, j.id_ecriture,
                 j.id_ligne_ecriture
        ROWS UNBOUNDED PRECEDING
    ) AS solde_cumule
FROM v_journaux j
JOIN compte_comptable c
    ON j.numero_compte = c.numero;

-- B.4.1 : Consultation de la balance

CREATE OR REPLACE VIEW v_balance AS
SELECT
    id_exercice,
    numero_compte,
    nom_compte,
    SUM(debit) AS total_debit,
    SUM(credit) AS total_credit,
    SUM(debit - credit) AS solde,
    GREATEST(SUM(debit - credit), 0)
        AS solde_debiteur,
    GREATEST(SUM(credit - debit), 0)
        AS solde_crediteur
FROM v_journaux
GROUP BY id_exercice, numero_compte, nom_compte;

-- B.4.2 : Preparation des donnees du bilan

CREATE OR REPLACE VIEW v_bilan AS
SELECT
    b.id_exercice,
    b.numero_compte,
    b.nom_compte,
    c.classe,
    c.type,
    b.solde,
    b.solde_debiteur,
    b.solde_crediteur
FROM v_balance b
JOIN compte_comptable c
    ON b.numero_compte = c.numero
WHERE c.classe::text IN ('1', '2', '3', '4', '5');

-- B.4.2 : Compte de resultats

CREATE OR REPLACE VIEW v_compte_resultats AS
SELECT
    x.id_exercice,

    COALESCE(SUM(
        CASE
            WHEN c.classe::text = '7'
            THEN b.total_credit - b.total_debit
            ELSE 0
        END
    ), 0) AS total_produits,

    COALESCE(SUM(
        CASE
            WHEN c.classe::text = '6'
            THEN b.total_debit - b.total_credit
            ELSE 0
        END
    ), 0) AS total_charges,

    COALESCE(SUM(
        CASE
            WHEN c.classe::text IN ('6', '7')
            THEN b.total_credit - b.total_debit
            ELSE 0
        END
    ), 0) AS resultat

FROM exercice x
LEFT JOIN v_balance b
    ON x.id_exercice = b.id_exercice
LEFT JOIN compte_comptable c
    ON b.numero_compte = c.numero
GROUP BY x.id_exercice;

-- B.4.2 : Synthese et equilibre du bilan

CREATE OR REPLACE VIEW v_bilan_synthese AS
SELECT
    r.id_exercice,

    COALESCE(SUM(
        CASE
            WHEN b.type::text = 'actif'
            THEN b.solde
            ELSE 0
        END
    ), 0) AS total_actif,

    COALESCE(SUM(
        CASE
            WHEN b.type::text = 'passif'
            THEN -b.solde
            ELSE 0
        END
    ), 0) AS total_dettes,

    r.resultat AS resultat_exercice,

    COALESCE(SUM(
        CASE
            WHEN b.type::text = 'passif'
            THEN -b.solde
            ELSE 0
        END
    ), 0) + r.resultat AS total_passif

FROM v_compte_resultats r
LEFT JOIN v_bilan b
    ON r.id_exercice = b.id_exercice
GROUP BY r.id_exercice, r.resultat;


-- B.4.2 : Consultation du bilan a une date donnee

CREATE OR REPLACE FUNCTION fn_bilan_a_date(
    p_id_exercice INTEGER,
    p_date DATE
)
RETURNS TABLE (
    id_exercice INTEGER,
    date_bilan DATE,
    total_actif NUMERIC,
    total_dettes NUMERIC,
    resultat_exercice NUMERIC,
    total_passif NUMERIC
)
LANGUAGE SQL
STABLE
AS $$
    WITH totaux AS (
        SELECT
            COALESCE(SUM(
                CASE
                    WHEN c.type::text = 'actif'
                    THEN j.debit - j.credit
                    ELSE 0
                END
            ), 0) AS actif,

            COALESCE(SUM(
                CASE
                    WHEN c.type::text = 'passif'
                    THEN j.credit - j.debit
                    ELSE 0
                END
            ), 0) AS dettes,

            COALESCE(SUM(
                CASE
                    WHEN c.type::text IN ('charge', 'produit')
                         AND j.id_exercice = p_id_exercice
                    THEN j.credit - j.debit
                    ELSE 0
                END
            ), 0) AS resultat_courant,

            COALESCE(SUM(
                CASE
                    WHEN c.type::text IN ('charge', 'produit')
                         AND j.id_exercice <> p_id_exercice
                    THEN j.credit - j.debit
                    ELSE 0
                END
            ), 0) AS resultat_anterieur

        FROM v_journaux j
        JOIN compte_comptable c
            ON j.numero_compte = c.numero
        WHERE j.date_ecriture <= p_date
    )
    SELECT
        p_id_exercice,
        p_date,
        actif,
        dettes,
        resultat_courant,
        dettes + resultat_courant + resultat_anterieur
    FROM totaux;
$$;

-- B.4.2 : Consultation du compte de resultats par periode

CREATE OR REPLACE FUNCTION fn_resultat_periode(
    p_date_debut DATE,
    p_date_fin DATE
)
RETURNS TABLE (
    date_debut DATE,
    date_fin DATE,
    total_produits NUMERIC,
    total_charges NUMERIC,
    resultat NUMERIC
)
LANGUAGE SQL
STABLE
AS $$
    SELECT
        p_date_debut,
        p_date_fin,

        COALESCE(SUM(
            CASE WHEN c.type = 'produit'
            THEN j.credit - j.debit
            ELSE 0 END
        ), 0),

        COALESCE(SUM(
            CASE WHEN c.type = 'charge'
            THEN j.debit - j.credit
            ELSE 0 END
        ), 0),

        COALESCE(SUM(
            CASE WHEN c.type IN ('produit', 'charge')
            THEN j.credit - j.debit
            ELSE 0 END
        ), 0)

    FROM v_journaux j
    JOIN compte_comptable c
        ON j.numero_compte = c.numero

    WHERE j.date_ecriture BETWEEN p_date_debut
                              AND p_date_fin;
$$;
