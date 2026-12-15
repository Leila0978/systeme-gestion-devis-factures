/**
 * Fournisseurs et factures d'achat (sans devis). Une facture d'achat a une ou plusieurs lignes
 * (base HT, taux, % de TVA déductible) ; la base (comptabiliser_achat) crée l'écriture ACH :
 * 601 Achats au débit (HT + TVA non déductible), 411 TVA à récupérer au débit, 440 Fournisseurs au crédit.
 */
const { QueryTypes } = require('sequelize');
const { sequelize } = require('../config/database');
const { ErreurMetier, repondreErreur } = require('../utils/erreursMetier');

const sel = (sql, replacements, transaction) =>
  sequelize.query(sql, { replacements, transaction, type: QueryTypes.SELECT });

exports.listerFournisseurs = async (req, res) => {
  try {
    const data = await sel(
      `SELECT f.*, (SELECT COUNT(*)::INT FROM facture_achat a WHERE a.id_fournisseur = f.id_fournisseur) AS nb_factures
       FROM fournisseur f ORDER BY f.nom`, {});
    res.json({ success: true, data });
  } catch (error) { repondreErreur(res, error, 'liste des fournisseurs'); }
};

exports.creerFournisseur = async (req, res) => {
  try {
    const { nom, adresse, email, numero_entreprise, numero_tva, iban } = req.body;
    if (!nom || !nom.trim()) throw new ErreurMetier(422, 'Le nom du fournisseur est obligatoire');
    if (numero_entreprise && !/^\d{10}$/.test(numero_entreprise)) {
      throw new ErreurMetier(422, "Le numéro d'entreprise compte 10 chiffres (ex. 0412345614)");
    }
    const [f] = await sel(
      `INSERT INTO fournisseur (nom, adresse, email, numero_entreprise, numero_tva, iban)
       VALUES (:nom, :adresse, :email, :ne, :tva, :iban) RETURNING *`,
      { nom: nom.trim(), adresse: adresse || null, email: email || null, ne: numero_entreprise || null,
        tva: numero_tva || null, iban: iban || null });
    res.status(201).json({ success: true, message: `Fournisseur ${f.nom} créé`, data: f });
  } catch (error) { repondreErreur(res, error, 'création fournisseur'); }
};

exports.listerAchats = async (req, res) => {
  try {
    const data = await sel(
      `SELECT a.id_facture_achat, a.numero_fournisseur, a.date_facture, a.date_echeance, a.format_recu,
              a.montant_ht, a.tva_deductible, a.montant_ttc, a.type_document, a.id_achat_corrige, a.motif,
              f.nom AS fournisseur, e.numero AS numero_ecriture
       FROM facture_achat a JOIN fournisseur f ON f.id_fournisseur = a.id_fournisseur
       LEFT JOIN ecriture e ON e.id_facture_achat = a.id_facture_achat
       ORDER BY a.date_facture DESC, a.id_facture_achat DESC`, {});
    res.json({ success: true, data });
  } catch (error) { repondreErreur(res, error, 'liste des achats'); }
};

// POST /api/achats { id_fournisseur, numero_fournisseur, date_facture, date_echeance, format_recu,
//                    lignes: [{ libelle, base_ht, id_taux, pourcentage_deductible }] }
// POST /api/achats/:id/note-credit { numero_fournisseur, date_facture, motif, lignes } : note de crédit
// reçue du fournisseur sur la facture d'achat :id → écriture NCA (440 D / 601 C / 411 C)
exports.creerNoteCreditAchat = async (req, res) => {
  try {
    const [orig] = await sel(
      "SELECT id_facture_achat, id_fournisseur, type_document FROM facture_achat WHERE id_facture_achat = :id",
      { id: req.params.id });
    if (!orig || orig.type_document !== 'facture') throw new ErreurMetier(404, "Facture d'achat introuvable");
    if (!req.body.motif || !String(req.body.motif).trim()) throw new ErreurMetier(422, 'Indiquez le motif de la note de crédit');
    req.noteCredit = { id_achat_corrige: orig.id_facture_achat, motif: String(req.body.motif).trim() };
    req.body.id_fournisseur = orig.id_fournisseur;
    return exports.creerAchat(req, res);
  } catch (error) { return repondreErreur(res, error, "note de crédit d'achat"); }
};

exports.creerAchat = async (req, res) => {
  try {
    const b = req.body;
    const nc = req.noteCredit || null;
    if (!b.id_fournisseur) throw new ErreurMetier(422, 'Choisissez le fournisseur');
    if (!b.numero_fournisseur || !b.numero_fournisseur.trim()) throw new ErreurMetier(422, 'Indiquez le numéro de la facture du fournisseur');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(b.date_facture || '')) throw new ErreurMetier(422, 'Indiquez la date de la facture');
    const lignes = Array.isArray(b.lignes) ? b.lignes : [];
    if (lignes.length === 0) throw new ErreurMetier(422, "La facture d'achat doit contenir au moins une ligne");

    const resultat = await sequelize.transaction(async (t) => {
      // Montants calculés par le serveur, taux par taux : TVA, puis part déductible
      let ht = 0; let ttc = 0; let deductible = 0;
      const prepare = [];
      for (const l of lignes) {
        const base = Math.round(parseFloat(l.base_ht) * 100);
        const pct = l.pourcentage_deductible === undefined || l.pourcentage_deductible === '' ? 100 : parseFloat(l.pourcentage_deductible);
        if (!(base > 0)) throw new ErreurMetier(422, 'Chaque ligne a une base HT positive');
        if (!(pct >= 0 && pct <= 100)) throw new ErreurMetier(422, 'Le % déductible est compris entre 0 et 100');
        if (!/^\d+$/.test(String(l.id_taux ?? ''))) throw new ErreurMetier(422, 'Choisissez le taux de TVA de chaque ligne');
        const [taux] = await sel('SELECT id_taux, taux FROM taux_tva WHERE id_taux = :id', { id: l.id_taux }, t);
        if (!taux) throw new ErreurMetier(422, 'Taux de TVA inconnu');
        const tva = Math.round(base * parseFloat(taux.taux) / 100);
        ht += base; ttc += base + tva; deductible += Math.round(tva * pct / 100);
        prepare.push({ libelle: (l.libelle || 'Achat').trim(), base: base / 100, pct, id_taux: taux.id_taux });
      }
      const [achat] = await sel(
        `INSERT INTO facture_achat (numero_fournisseur, date_facture, date_echeance, format_recu,
            montant_ht, tva_deductible, montant_ttc, id_fournisseur${nc ? ', type_document, id_achat_corrige, motif' : ''})
         VALUES (:numero, :date, :echeance, :format, :ht, :ded, :ttc, :fournisseur${nc ? ", 'note_credit', :corrige, :motif" : ''}) RETURNING *`,
        { numero: b.numero_fournisseur.trim(), date: b.date_facture, echeance: b.date_echeance || null,
          format: ['papier', 'pdf', 'peppol'].includes(b.format_recu) ? b.format_recu : 'papier',
          ht: ht / 100, ded: deductible / 100, ttc: ttc / 100, fournisseur: b.id_fournisseur,
          corrige: nc ? nc.id_achat_corrige : null, motif: nc ? nc.motif : null }, t);
      for (const l of prepare) {
        await sel(
          `INSERT INTO ligne_facture_achat (libelle, base_ht, pourcentage_deductible, id_taux, id_facture_achat)
           VALUES (:libelle, :base, :pct, :id_taux, :achat) RETURNING id_ligne_facture_achat`,
          { ...l, achat: achat.id_facture_achat }, t);
      }
      const [cpt] = await sel('SELECT comptabiliser_achat(:achat, :user) AS id', { achat: achat.id_facture_achat, user: req.user.id_utilisateur }, t);
      const [ecr] = await sel('SELECT numero FROM ecriture WHERE id_ecriture = :id', { id: cpt.id }, t);
      return { ...achat, numero_ecriture: ecr.numero };
    });
    res.status(201).json({ success: true,
      message: `${nc ? "Note de crédit d'achat" : "Facture d'achat"} ${resultat.numero_fournisseur} enregistrée et comptabilisée (écriture ${resultat.numero_ecriture})`,
      data: resultat });
  } catch (error) { repondreErreur(res, error, 'facture d\'achat'); }
};
