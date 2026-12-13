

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
