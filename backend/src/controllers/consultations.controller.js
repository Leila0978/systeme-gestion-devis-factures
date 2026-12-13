

// B.4 : Consultations comptables

const { sequelize } = require('../config/database');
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
            { replacements: { journal: journal || null, du: du || null, au: au || null },
              type: QueryTypes.SELECT });
        res.json({ success: true, data });
    } catch (e) { erreur(res, e); }
};

// États à une date : balance par compte (classe et type), bilan et compte de résultats
exports.getEtats = async (req, res) => {
    try {
        const { exercice, date } = req.query;
        if (!/^\d+$/.test(String(exercice || '')) || !dateValide(date)) {
            return res.status(400).json({ success: false, message: 'Paramètres requis : exercice et date (AAAA-MM-JJ)' });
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
        res.json({ success: true, data: { comptes, bilan } });
    } catch (e) { erreur(res, e); }
};
