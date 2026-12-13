/**
 * Contrôleur de l'état préparatoire de TVA (partie 3 de l'étape 3).
 *   GET /api/tva/etat?annee=2026&numero=4[&periodicite=mensuelle][&format=csv]
 *   GET /api/tva/parametres
 *   PUT /api/tva/parametres   { "periodicite_tva": "mensuelle" }
 */
const service = require('../services/tva.service');
const { etatEnCSV } = require('../utils/tva');

const erreur = (res, e) => {
  const code = e.statusCode || 500;
  if (code === 500) console.error('Erreur état de TVA :', e);
  res.status(code).json({ success: false, message: code === 500 ? 'Erreur lors du calcul de l\'état de TVA' : e.message });
};

exports.getEtat = async (req, res) => {
  try {
    const { annee, numero, periodicite, format } = req.query;
    if (!annee || !numero) {
      return res.status(400).json({ success: false, message: 'Paramètres requis : annee et numero (trimestre 1-4 ou mois 1-12)' });
    }
    const resultat = await service.calculerEtat({ annee, numero, periodicite });
    if (format === 'csv') {
      const nom = `etat_tva_${resultat.periode.debut}_${resultat.periode.fin}.csv`;
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${nom}"`);
      return res.send(etatEnCSV(resultat.periode, resultat.etat, resultat.concordance));
    }
    res.json({ success: true, data: resultat });
  } catch (e) {
    erreur(res, e);
  }
};

exports.getParametres = async (req, res) => {
  try {
    res.json({ success: true, data: { periodicite_tva: await service.lirePeriodicite() } });
  } catch (e) {
    erreur(res, e);
  }
};

exports.updateParametres = async (req, res) => {
  try {
    const p = await service.modifierPeriodicite(req.body && req.body.periodicite_tva);
    res.json({ success: true, message: `Périodicité de TVA : ${p}`, data: { periodicite_tva: p } });
  } catch (e) {
    erreur(res, e);
  }
};
