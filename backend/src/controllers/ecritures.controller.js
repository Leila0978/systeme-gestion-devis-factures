/**
 * Écritures saisies à la main (opérations diverses : amortissement, correction, apport…).
 * Cycle de vie (partie 2, trigger fn_ecriture_regles) :
 *   brouillon  → modifiable, supprimable, peut être déséquilibrée le temps de la saisie
 *   validee    → figée ; la base refuse la validation si débit ≠ crédit ou s'il y a moins de 2 lignes (422)
 * Journal d'audit : id_utilisateur (qui a passé l'écriture), id_utilisateur_validation + date_validation
 * (qui l'a validée, et quand).
 * Droits : comptable C (créer), L (lire), V (valider) ; admin et super-admin lisent.
 */
const { QueryTypes } = require('sequelize');
const { sequelize } = require('../config/database');
const { ErreurMetier, repondreErreur } = require('../utils/erreursMetier');

const JOURNAUX_MANUELS = ['OD', 'BAN'];   // VEN et ACH sont alimentés par les factures
const dateValide = (d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d);
const arrondi = (v) => Math.round((parseFloat(v) || 0) * 100) / 100;

// GET /api/ecritures/comptes : plan comptable pour la saisie
exports.comptes = async (req, res) => {
  try {
    const data = await sequelize.query(
      'SELECT numero, libelle, classe, type FROM compte_comptable ORDER BY numero',
      { type: QueryTypes.SELECT });
    res.json({ success: true, data });
  } catch (error) { repondreErreur(res, error, 'plan comptable'); }
};

// GET /api/ecritures?statut=brouillon|validee&journal=OD : écritures avec leurs lignes et l'audit
exports.lister = async (req, res) => {
  try {
    const rows = await sequelize.query(
      `SELECT e.id_ecriture, e.numero, e.date_ecriture::TEXT AS date_ecriture, e.libelle, e.statut,
              j.code AS journal, uc.email AS saisie_par, uv.email AS validee_par,
              to_char(e.date_validation, 'DD/MM/YYYY HH24:MI') AS date_validation,
              c.numero AS compte, c.libelle AS nom_compte, l.libelle AS libelle_ligne, l.debit, l.credit
       FROM ecriture e
       JOIN journal j ON j.id_journal = e.id_journal
       LEFT JOIN utilisateur uc ON uc.id_utilisateur = e.id_utilisateur
       LEFT JOIN utilisateur uv ON uv.id_utilisateur = e.id_utilisateur_validation
       LEFT JOIN ligne_ecriture l ON l.id_ecriture = e.id_ecriture
       LEFT JOIN compte_comptable c ON c.id_compte = l.id_compte
       WHERE (CAST(:statut AS TEXT) IS NULL OR e.statut = :statut)
         AND (CAST(:journal AS TEXT) IS NULL OR j.code = :journal)
         -- seulement les écritures saisies à la main (pas celles créées par une facture, un achat,
         -- un paiement ou un remboursement)
         AND e.id_facture IS NULL AND e.id_facture_achat IS NULL AND e.id_note_credit_remboursement IS NULL
         AND NOT EXISTS (SELECT 1 FROM paiement p WHERE p.id_ecriture = e.id_ecriture)
       ORDER BY e.date_ecriture DESC, e.id_ecriture DESC, l.debit DESC, l.id_ligne_ecriture`,
      { replacements: { statut: req.query.statut || null, journal: req.query.journal || null }, type: QueryTypes.SELECT });
    const parId = new Map();
    rows.forEach((r) => {
      if (!parId.has(r.id_ecriture)) {
        const { compte, nom_compte, libelle_ligne, debit, credit, ...tete } = r;
        parId.set(r.id_ecriture, { ...tete, lignes: [], total_debit: 0, total_credit: 0 });
      }
      const e = parId.get(r.id_ecriture);
      if (r.compte) {
        e.lignes.push({ compte: r.compte, nom_compte: r.nom_compte, libelle: r.libelle_ligne, debit: r.debit, credit: r.credit });
        e.total_debit = arrondi(e.total_debit + parseFloat(r.debit));
        e.total_credit = arrondi(e.total_credit + parseFloat(r.credit));
      }
    });
    res.json({ success: true, data: [...parId.values()] });
  } catch (error) { repondreErreur(res, error, 'liste des écritures'); }
};

// POST /api/ecritures { date, journal, libelle, lignes:[{compte, debit, credit, libelle}], valider }
// valider = true : création et validation dans la même transaction → si la base refuse, rien n'est gardé.
exports.creer = async (req, res) => {
  try {
    const { date, libelle, valider } = req.body;
    const journal = req.body.journal || 'OD';
    const lignes = Array.isArray(req.body.lignes) ? req.body.lignes : [];
    if (!dateValide(date)) throw new ErreurMetier(422, "Indiquez la date de l'écriture");
    if (!libelle || !String(libelle).trim()) throw new ErreurMetier(422, "Indiquez le libellé de l'écriture");
    if (!JOURNAUX_MANUELS.includes(journal)) {
      throw new ErreurMetier(422, 'Saisie manuelle possible dans les journaux OD et BAN (VEN et ACH viennent des factures)');
    }
    const propres = lignes.map((l, i) => {
      const debit = arrondi(l.debit); const credit = arrondi(l.credit);
      if (!l.compte) throw new ErreurMetier(422, `Ligne ${i + 1} : choisissez un compte`);
      if (debit < 0 || credit < 0) throw new ErreurMetier(422, `Ligne ${i + 1} : montants négatifs interdits`);
      if ((debit > 0) === (credit > 0)) throw new ErreurMetier(422, `Ligne ${i + 1} : un montant au débit OU au crédit`);
      return { compte: String(l.compte), debit, credit, libelle: l.libelle || null };
    });
    if (propres.length < 2) throw new ErreurMetier(422, 'Une écriture a au moins deux lignes (partie double)');

    const id = await sequelize.transaction(async (t) => {
      const [r] = await sequelize.query(
        'SELECT fn_nouvelle_ecriture(:journal, CAST(:date AS DATE), :libelle, :user) AS id',
        { replacements: { journal, date, libelle: String(libelle).trim(), user: req.user.id_utilisateur }, type: QueryTypes.SELECT, transaction: t });
      for (const l of propres) {
        const [c] = await sequelize.query('SELECT id_compte FROM compte_comptable WHERE numero = :n',
          { replacements: { n: l.compte }, type: QueryTypes.SELECT, transaction: t });
        if (!c) throw new ErreurMetier(422, `Le compte ${l.compte} n'existe pas dans le plan comptable`);
        await sequelize.query(
          'INSERT INTO ligne_ecriture (debit, credit, libelle, id_ecriture, id_compte) VALUES (:d, :c, :lib, :e, :compte)',
          { replacements: { d: l.debit, c: l.credit, lib: l.libelle, e: r.id, compte: c.id_compte }, transaction: t });
      }
      if (valider) {
        await sequelize.query(
          "UPDATE ecriture SET statut = 'validee', id_utilisateur_validation = :user WHERE id_ecriture = :id",
          { replacements: { id: r.id, user: req.user.id_utilisateur }, transaction: t });
      }
      return r.id;
    });
    const [e] = await sequelize.query('SELECT numero, statut FROM ecriture WHERE id_ecriture = :id',
      { replacements: { id }, type: QueryTypes.SELECT });
    res.status(201).json({ success: true, data: { id_ecriture: id, ...e },
      message: `Écriture ${e.numero} ${e.statut === 'validee' ? 'validée' : 'enregistrée en brouillon'}` });
  } catch (error) { repondreErreur(res, error, "création d'écriture"); }
};

// POST /api/ecritures/:id/valider : la base contrôle l'équilibre et note qui valide et quand
exports.valider = async (req, res) => {
  try {
    const [e] = await sequelize.query('SELECT numero, statut FROM ecriture WHERE id_ecriture = :id',
      { replacements: { id: req.params.id }, type: QueryTypes.SELECT });
    if (!e) throw new ErreurMetier(404, 'Écriture introuvable');
    if (e.statut === 'validee') throw new ErreurMetier(422, `L'écriture ${e.numero} est déjà validée`);
    await sequelize.query(
      "UPDATE ecriture SET statut = 'validee', id_utilisateur_validation = :user WHERE id_ecriture = :id",
      { replacements: { id: req.params.id, user: req.user.id_utilisateur } });
    res.json({ success: true, message: `Écriture ${e.numero} validée` });
  } catch (error) { repondreErreur(res, error, "validation d'écriture"); }
};

// DELETE /api/ecritures/:id : seulement un brouillon (la base refuse pour une écriture validée → 422)
exports.supprimer = async (req, res) => {
  try {
    const [e] = await sequelize.query('SELECT numero FROM ecriture WHERE id_ecriture = :id',
      { replacements: { id: req.params.id }, type: QueryTypes.SELECT });
    if (!e) throw new ErreurMetier(404, 'Écriture introuvable');
    await sequelize.query('DELETE FROM ecriture WHERE id_ecriture = :id', { replacements: { id: req.params.id } });
    res.json({ success: true, message: `Brouillon ${e.numero} supprimé` });
  } catch (error) { repondreErreur(res, error, "suppression d'écriture"); }
};
