

// B.4 : Consultations comptables

const { sequelize } = require('../config/database');
const { repondreErreur } = require('../utils/erreursMetier');
const { QueryTypes } = require('sequelize');

const erreur = (res, e) => {
    console.error('Erreur consultation comptable :', e);
    return res.status(500).json({
        success: false,
        message: 'Erreur lors de la consultation comptable'
    });
};

// Consultation du grand livre
exports.getGrandLivre = async (req, res) => {
    try {
        const data = await sequelize.query(
            `SELECT * FROM v_grand_livre
             ORDER BY id_exercice, numero_compte, date_ecriture`,
            { type: QueryTypes.SELECT }
        );

        res.json({ success: true, data });
    } catch (e) {
        erreur(res, e);
    }
};

// Consultation de la balance
exports.getBalance = async (req, res) => {
    try {
        const data = await sequelize.query(
            `SELECT * FROM v_balance
             ORDER BY id_exercice, numero_compte`,
            { type: QueryTypes.SELECT }
        );

        res.json({ success: true, data });
    } catch (e) {
        erreur(res, e);
    }
};

// Un exercice demandé qui n'existe pas est refusé (404) au lieu d'un bilan à 0
const exerciceExiste = async (exercice) => {
    const [r] = await sequelize.query(
        'SELECT 1 AS ok FROM exercice WHERE id_exercice = CAST(:exercice AS INTEGER)',
        { replacements: { exercice }, type: QueryTypes.SELECT });
    return !!r;
};
const EXERCICE_INTROUVABLE = { success: false, message: 'Exercice introuvable' };

// Consultation du bilan a une date donnee
exports.getBilan = async (req, res) => {
    try {
        const { exercice, date } = req.query;

        if (
            typeof exercice !== 'string' ||
            !/^\d+$/.test(exercice) ||
            Number(exercice) < 1 ||
            Number(exercice) > 2147483647 ||
            typeof date !== 'string' ||
            !/^\d{4}-\d{2}-\d{2}$/.test(date)
        ) {
            return res.status(400).json({
                success: false,
                message: 'Parametres requis : exercice et date (AAAA-MM-JJ)'
            });
        }

        const d = new Date(date + 'T00:00:00Z');

        if (
            Number.isNaN(d.getTime()) ||
            d.toISOString().slice(0, 10) !== date ||
            date.startsWith('0000-')
        ) {
            return res.status(400).json({
                success: false,
                message: 'Date invalide'
            });
        }

        if (!(await exerciceExiste(exercice))) {
            return res.status(404).json(EXERCICE_INTROUVABLE);
        }

        const data = await sequelize.query(
            `SELECT * FROM fn_bilan_a_date(
                CAST(:exercice AS INTEGER),
                CAST(:date AS DATE)
            )`,
            {
                replacements: { exercice, date },
                type: QueryTypes.SELECT
            }
        );

        res.json({ success: true, data: data[0] });
    } catch (e) {
        erreur(res, e);
    }
};

// ---------------------------------------------------------------------------
// Étape 4 : données pour les écrans comptables
// ---------------------------------------------------------------------------
const dateValide = (d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d)
    && !Number.isNaN(new Date(d + 'T00:00:00Z').getTime());

// Exercices disponibles (pour la liste déroulante des écrans)
exports.getExercices = async (req, res) => {
    try {
        const data = await sequelize.query(
            `SELECT id_exercice, date_debut, date_fin FROM exercice ORDER BY date_debut DESC`,
            { type: QueryTypes.SELECT });
        res.json({ success: true, data });
    } catch (e) { erreur(res, e); }
};

// POST /api/comptabilite/exercices { date_debut, date_fin } : nouvel exercice à date libre
// (ex. 27/02/2028 → 26/02/2029) ; la base crée les trimestres et refuse chevauchement ou trou (EXE-1 à 4)
exports.creerExercice = async (req, res) => {
    try {
        const { date_debut, date_fin } = req.body;
        if (!dateValide(date_debut) || !dateValide(date_fin)) {
            return res.status(422).json({ success: false, message: 'Indiquez la date de début et la date de fin (AAAA-MM-JJ)' });
        }
        const [r] = await sequelize.query('SELECT creer_exercice(CAST(:d AS DATE), CAST(:f AS DATE)) AS id',
            { replacements: { d: date_debut, f: date_fin }, type: QueryTypes.SELECT });
        const [ex] = await sequelize.query(
            `SELECT e.id_exercice, e.date_debut::TEXT AS date_debut, e.date_fin::TEXT AS date_fin,
                    (SELECT COUNT(*)::INT FROM periode p WHERE p.id_exercice = e.id_exercice) AS nb_trimestres
             FROM exercice e WHERE e.id_exercice = :id`,
            { replacements: { id: r.id }, type: QueryTypes.SELECT });
        res.status(201).json({
            success: true, data: ex,
            message: `Exercice du ${date_debut.split('-').reverse().join('/')} au ${date_fin.split('-').reverse().join('/')} créé (${ex.nb_trimestres} trimestres)`
        });
    } catch (e) { repondreErreur(res, e, "création d'exercice"); }
};

// Journaux : écritures validées, avec leurs lignes, filtrables par journal et par période
exports.getJournaux = async (req, res) => {
    try {
        const { journal, du, au } = req.query;
        if ((du && !dateValide(du)) || (au && !dateValide(au))) {
            return res.status(400).json({ success: false, message: 'Dates au format AAAA-MM-JJ' });
        }
        const data = await sequelize.query(
            `SELECT journal, id_ecriture, numero_ecriture, date_ecriture, libelle,
                    numero_compte, nom_compte, debit, credit
             FROM v_journaux
             WHERE (CAST(:journal AS TEXT) IS NULL OR journal = :journal)
               AND (CAST(:du AS DATE) IS NULL OR date_ecriture >= CAST(:du AS DATE))
               AND (CAST(:au AS DATE) IS NULL OR date_ecriture <= CAST(:au AS DATE))
             ORDER BY date_ecriture, id_ecriture, id_ligne_ecriture`,
            {
                replacements: { journal: journal || null, du: du || null, au: au || null },
                type: QueryTypes.SELECT
            });
        res.json({ success: true, data });
    } catch (e) { erreur(res, e); }
};

// États à une date : balance par compte (classe et type), bilan et compte de résultats
exports.getEtats = async (req, res) => {
    try {
        const { exercice, date, du } = req.query;
        if (!/^\d+$/.test(String(exercice || '')) || !dateValide(date)) {
            return res.status(400).json({ success: false, message: 'Paramètres requis : exercice et date (AAAA-MM-JJ)' });
        }
        if (!(await exerciceExiste(exercice))) {
            return res.status(404).json(EXERCICE_INTROUVABLE);
        }
        // Vérification de la période du grand livre
        if (du !== undefined && (
            !dateValide(du) ||
            new Date(du + 'T00:00:00Z').toISOString().slice(0, 10) !== du ||
            du.startsWith('0000-') ||
            du > date
        )) {
            return res.status(400).json({
                success: false,
                message: 'Date de début invalide'
            });
        }
        // Vérification des bornes de l'exercice
        if (du !== undefined) {
            const [ex] = await sequelize.query(
                `SELECT date_debut::TEXT AS date_debut,
                date_fin::TEXT AS date_fin
         FROM exercice
         WHERE id_exercice = CAST(:exercice AS INTEGER)`,
                {
                    replacements: { exercice },
                    type: QueryTypes.SELECT
                }
            );

            if (
                du < ex.date_debut ||
                date > ex.date_fin ||
                date < ex.date_debut ||
                new Date(date + 'T00:00:00Z').toISOString().slice(0, 10) !== date
            ) {
                return res.status(400).json({
                    success: false,
                    message: "La période doit appartenir à l'exercice sélectionné"
                });
            }
        }
        const comptes = await sequelize.query(
            `SELECT j.numero_compte, j.nom_compte, c.classe, c.type,
                    SUM(j.debit) AS total_debit, SUM(j.credit) AS total_credit,
                    SUM(j.debit - j.credit) AS solde
             FROM v_journaux j JOIN compte_comptable c ON c.numero = j.numero_compte
             WHERE j.id_exercice = CAST(:exercice AS INTEGER) AND j.date_ecriture <= CAST(:date AS DATE)
             GROUP BY j.numero_compte, j.nom_compte, c.classe, c.type
             ORDER BY j.numero_compte`,
            { replacements: { exercice, date }, type: QueryTypes.SELECT });
        const [bilan] = await sequelize.query(
            `SELECT * FROM fn_bilan_a_date(CAST(:exercice AS INTEGER), CAST(:date AS DATE))`,
            { replacements: { exercice, date }, type: QueryTypes.SELECT });
        const comptesBilan = await sequelize.query(
            `SELECT j.numero_compte, j.nom_compte, c.classe, c.type,
            SUM(j.debit - j.credit) AS solde
     FROM v_journaux j
     JOIN compte_comptable c ON c.numero = j.numero_compte
     WHERE j.date_ecriture <= CAST(:date AS DATE)
       AND c.type::text IN ('actif', 'passif')
     GROUP BY j.numero_compte, j.nom_compte, c.classe, c.type
     ORDER BY j.numero_compte`,
            { replacements: { date }, type: QueryTypes.SELECT }
        );
        // Grand livre : calcul des soldes d'ouverture
        const comptesGrandLivre = await sequelize.query(
            `SELECT
        j.numero_compte,
        j.nom_compte,
        c.type,
        SUM(
            CASE
                WHEN j.date_ecriture < COALESCE(
                    CAST(:du AS DATE), x.date_debut
                )
                THEN j.debit - j.credit
                ELSE 0
            END
        ) AS solde_ouverture
     FROM v_journaux j
     JOIN compte_comptable c
        ON c.numero = j.numero_compte
     JOIN exercice x
        ON x.id_exercice = CAST(:exercice AS INTEGER)
     WHERE j.date_ecriture <= CAST(:date AS DATE)
       AND (
           c.type::text IN ('actif', 'passif')
           OR j.id_exercice = x.id_exercice
       )
     GROUP BY j.numero_compte, j.nom_compte, c.type
     ORDER BY j.numero_compte`,
            {
                replacements: {
                    exercice,
                    date,
                    du: du || null
                },
                type: QueryTypes.SELECT
            }
        );
        bilan.resultat_anterieur =
            Number(bilan.total_passif) -
            Number(bilan.total_dettes) -
            Number(bilan.resultat_exercice);

        res.json({
            success: true,
            data: { comptes, bilan, comptesBilan, comptesGrandLivre }
        });
    } catch (e) { erreur(res, e); }
};

// B.4.2 : Compte de resultats par periode

exports.getResultat = async (req, res) => {
    try {
        const { du, au } = req.query;

        const dateCorrecte = (d) => {
            if (typeof d !== 'string' ||
                !/^\d{4}-\d{2}-\d{2}$/.test(d)) {
                return false;
            }

            const date = new Date(d + 'T00:00:00Z');

            return !Number.isNaN(date.getTime()) &&
                date.toISOString().slice(0, 10) === d &&
                !d.startsWith('0000-');
        };

        if (!dateCorrecte(du) || !dateCorrecte(au) || du > au) {
            return res.status(422).json({
                success: false,
                message: 'Veuillez indiquer une periode valide.'
            });
        }

        const [data] = await sequelize.query(
            `SELECT * FROM fn_resultat_periode(
                CAST(:du AS DATE),
                CAST(:au AS DATE)
            )`,
            {
                replacements: { du, au },
                type: QueryTypes.SELECT
            }
        );

        res.json({ success: true, data });

    } catch (e) {
        erreur(res, e);
    }
};
