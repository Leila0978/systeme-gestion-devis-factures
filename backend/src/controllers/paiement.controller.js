/**
 * Paiements reçus (demande du prof du 10/12) : confirmés à la main, avec leur date.
 * Qui : le comptable (ou le super-admin) ; l'admin, qui émet les factures, ne fait que lire
 * → séparation des tâches. La base (enregistrer_paiement, b2_11) crée l'écriture de banque
 * 550 D / 400 C à la date du paiement et met la facture à « payée » ou « partielle ».
 */
const { QueryTypes } = require('sequelize');
const { sequelize } = require('../config/database');
const { ErreurMetier, repondreErreur } = require('../utils/erreursMetier');

const dateValide = (d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d);

// Liste des paiements (option : ceux d'une facture)
exports.lister = async (req, res) => {
  try {
    const data = await sequelize.query(
      `SELECT p.id_paiement, p.numero_paiement, p.date_paiement::DATE AS date_paiement, p.montant,
              p.mode_paiement, p.reference_transaction, f.numero_facture, e.numero AS numero_ecriture,
              u.email AS confirme_par
       FROM paiement p JOIN facture f ON f.id_facture = p.id_facture
       LEFT JOIN ecriture e ON e.id_ecriture = p.id_ecriture
       LEFT JOIN utilisateur u ON u.id_utilisateur = p.id_utilisateur
       WHERE (CAST(:facture AS INTEGER) IS NULL OR p.id_facture = CAST(:facture AS INTEGER))
       ORDER BY p.date_paiement, p.id_paiement`,
      { replacements: { facture: req.query.facture || null }, type: QueryTypes.SELECT });
    res.json({ success: true, data });
  } catch (error) { repondreErreur(res, error, 'liste des paiements'); }
};

// POST /api/factures/:id/paiement  { date, montant, mode, reference }
exports.enregistrer = async (req, res) => {
  try {
    const { date, mode, reference } = req.body;
    const montant = parseFloat(req.body.montant);
    if (!dateValide(date)) throw new ErreurMetier(422, 'Indiquez la date du paiement');
    if (!(montant > 0)) throw new ErreurMetier(422, 'Indiquez un montant positif');
    // Module comptable coupé : pas d'écriture BAN, mais le paiement est gardé (date, montant, qui)
    // et les mêmes contrôles que la fonction enregistrer_paiement s'appliquent.
    if (!require('../modules/comptabilite').actif()) {
      const data = await sequelize.transaction(async (t) => {
        const q = (sql, replacements) => sequelize.query(sql, { replacements, type: QueryTypes.SELECT, transaction: t });
        const [f] = await q(`SELECT id_facture, numero_facture, type_document, statut_document,
                                    CAST(date_emission AS DATE)::TEXT AS date_emission, montant_restant
                             FROM facture WHERE id_facture = CAST(:id AS INTEGER) FOR UPDATE`, { id: req.params.id });
        if (!f) throw new ErreurMetier(404, 'Facture introuvable');
        if (f.type_document !== 'facture' || f.statut_document !== 'emise') {
          throw new ErreurMetier(422, 'Un paiement se fait sur une facture émise (pas un brouillon ni une note de crédit)');
        }
        if (date < f.date_emission) throw new ErreurMetier(422, `Le paiement ne peut pas précéder la facture (${f.date_emission.split('-').reverse().join('/')})`);
        if (montant > parseFloat(f.montant_restant) + 0.001) {
          throw new ErreurMetier(422, `Montant supérieur au reste à payer (${parseFloat(f.montant_restant).toFixed(2).replace('.', ',')} €)`);
        }
        const annee = date.slice(0, 4);
        await q('SELECT pg_advisory_xact_lock(hashtext(:cle))', { cle: `PAI-${annee}` });
        const [n] = await q(`SELECT COUNT(*) + 1 AS n FROM paiement WHERE numero_paiement LIKE :p`, { p: `PAI-${annee}-%` });
        const numero = `PAI-${annee}-${String(n.n).padStart(3, '0')}`;
        await q(`INSERT INTO paiement (numero_paiement, date_paiement, montant, mode_paiement, reference_transaction, id_facture, id_utilisateur)
                 VALUES (:numero, CAST(:date AS DATE), :montant, :mode, :ref, :id, :user) RETURNING id_paiement`,
          { numero, date, montant, mode: mode || 'virement', ref: reference || null, id: f.id_facture, user: req.user.id_utilisateur });
        const [m] = await q(`UPDATE facture SET montant_paye = COALESCE(montant_paye, 0) + :montant,
                                    montant_restant = montant_restant - :montant,
                                    statut_paiement = CASE WHEN montant_restant - :montant <= 0.001 THEN 'payee' ELSE 'partielle' END
                             WHERE id_facture = :id RETURNING montant_restant`, { montant, id: f.id_facture });
        return { numero, numero_facture: f.numero_facture, montant_restant: m.montant_restant };
      });
      return res.status(201).json({ success: true,
        message: `Paiement ${data.numero} enregistré sur ${data.numero_facture} — reste à payer : ${parseFloat(data.montant_restant).toFixed(2).replace('.', ',')} €`,
        data });
    }
    const data = await sequelize.transaction(async (t) => {
      const [p] = await sequelize.query(
        `SELECT enregistrer_paiement(CAST(:facture AS INTEGER), CAST(:date AS DATE), :montant, :mode, :reference, :user) AS id`,
        { replacements: { facture: req.params.id, date, montant, mode: mode || 'virement', reference: reference || '',
                          user: req.user.id_utilisateur }, type: QueryTypes.SELECT, transaction: t });
      const [r] = await sequelize.query(
        `SELECT p.numero_paiement, e.numero AS numero_ecriture, f.numero_facture, f.montant_restant, f.statut_paiement
         FROM paiement p JOIN ecriture e ON e.id_ecriture = p.id_ecriture JOIN facture f ON f.id_facture = p.id_facture
         WHERE p.id_paiement = :id`,
        { replacements: { id: p.id }, type: QueryTypes.SELECT, transaction: t });
      return r;
    });
    res.status(201).json({ success: true,
      message: `Paiement ${data.numero_paiement} enregistré sur ${data.numero_facture} (écriture ${data.numero_ecriture}) — reste à payer : ${parseFloat(data.montant_restant).toFixed(2).replace('.', ',')} €`,
      data });
  } catch (error) { repondreErreur(res, error, 'paiement'); }
};
