const { Facture, Client, Devis, LigneDevis } = require('../models');
const { pdfFacture } = require('../utils/pdfFacture');
const { archiverFacture, verifierArchive, controlerArchives } = require('../utils/archivage');
const { filtreClient, refusAutreClient } = require('../permissions/proprietaire');
const { QueryTypes } = require('sequelize');
const { sequelize } = require('../config/database');
const { ErreurMetier, repondreErreur } = require('../utils/erreursMetier');
const { comptabiliserFacture } = require('../modules/comptabilite');

exports.getAllFactures = async (req, res) => {
  try {
    // Client : seulement SES factures (filtre dans la requête à la base)
    const idClient = await filtreClient(req.user, 'factures');
    const factures = await Facture.findAll({
      where: idClient === null ? {} : { id_client: idClient },
      include: [{ model: Client }],
      order: [['date_emission', 'DESC']]
    });
    // Cohérence avec l'archive : 'alerte' = modifiée dans la base après son émission
    const integrite = await controlerArchives();
    const data = factures.map((f) => ({ ...f.toJSON(), integrite: integrite.get(f.id_facture) || null }));
    res.json({ success: true, data });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

exports.generatePDF = async (req, res) => {
  try {
    const { id } = req.params;
    
    const facture = await Facture.findByPk(id, {
      include: [{ model: Client }]
    });

    if (!facture) {
      return res.status(404).json({ success: false, message: 'Facture non trouvée' });
    }
    const idClient = await filtreClient(req.user, 'factures');
    if (idClient !== null && facture.id_client !== idClient) return refusAutreClient(res);

    // Point 2 (archivage) : une facture émise est toujours téléchargée depuis son ARCHIVE
    // (PDF gardé à l'émission, jamais recréé). Un brouillon reste un simple aperçu.
    const estNote = facture.type_document === 'note_credit';
    let archive = null;
    try {
      archive = await archiverFacture(facture.id_facture, req.user.id_utilisateur);
    } catch (e) {
      // Table archive_facture absente (migration pas encore lancée) : PDF créé comme avant
      console.error('Archivage indisponible :', e.message);
    }
    const pdf = archive ? archive.pdf : await pdfFacture(facture.id_facture);
    if (archive) res.setHeader('X-Empreinte-SHA256', archive.pdf_sha256);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename=${estNote ? 'note-credit' : 'facture'}-${facture.numero_facture}.pdf`);
    res.send(pdf);

  } catch (error) {
    console.error('Erreur PDF:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

// Point 2 (archivage) : l'archive de cette facture a-t-elle été modifiée depuis l'émission ?
exports.verifierArchive = async (req, res) => {
  try {
    const facture = await Facture.findByPk(req.params.id);
    if (!facture) return res.status(404).json({ success: false, message: 'Facture non trouvée' });
    const idClient = await filtreClient(req.user, 'factures');
    if (idClient !== null && facture.id_client !== idClient) return refusAutreClient(res);
    res.json({ success: true, data: await verifierArchive(facture.id_facture) });
  } catch (error) {
    repondreErreur(res, error, 'vérification de l\'archive');
  }
};

module.exports = exports;


/**
 * Lignes d'une facture, avec ce qui reste à créditer par taux
 * (sert à préparer la note de crédit dans l'écran Factures).
 */
exports.getLignes = async (req, res) => {
  try {
    const [facture] = await sequelize.query(
      `SELECT id_facture, numero_facture, type_document, statut_document, montant_ttc, remise, id_client
       FROM facture WHERE id_facture = :id`,
      { replacements: { id: req.params.id }, type: QueryTypes.SELECT });
    if (!facture) throw new ErreurMetier(404, 'Facture introuvable');
    const idClient = await filtreClient(req.user, 'factures');
    if (idClient !== null && facture.id_client !== idClient) return refusAutreClient(res);
    const lignes = await sequelize.query(
      `SELECT l.id_ligne_facture, l.intitule, l.quantite, l.prix_unitaire, l.total_ligne, l.id_taux, t.taux
       FROM ligne_facture l JOIN taux_tva t ON t.id_taux = l.id_taux
       WHERE l.id_facture = :id ORDER BY l.ordre, l.id_ligne_facture`,
      { replacements: { id: facture.id_facture }, type: QueryTypes.SELECT });
    const [credit] = await sequelize.query(
      `SELECT COALESCE(SUM(montant_ttc), 0) AS ttc FROM facture
       WHERE id_facture_corrigee = :id AND statut_document = 'emise'`,
      { replacements: { id: facture.id_facture }, type: QueryTypes.SELECT });
    res.json({ success: true, data: { facture, lignes, deja_credite_ttc: credit.ttc } });
  } catch (error) {
    repondreErreur(res, error, 'lignes de facture');
  }
};

/**
 * Note de crédit sur une facture émise — même chaîne que la facture, dans UNE transaction :
 *   1. la facture d'origine doit être une facture émise (pas une note, pas un brouillon) ;
 *   2. pour chaque ligne, l'admin indique le montant HT à créditer (au maximum le total de la ligne) ;
 *      la note garde le taux de TVA de chaque ligne, et la TVA est calculée taux par taux ;
 *   3. numéro continu par année (NC-AAAA-nnn), sans trou ni doublon ;
 *   4. note créée en brouillon, lignes ajoutées, puis émise : les triggers de la partie 2
 *      refusent une note supérieure au montant restant de la facture (RF-5) ;
 *   5. écriture VEN validée par comptabiliser_facture() (700 D / 451 D / 400 C) ;
 *   6. le montant restant dû de la facture d'origine diminue.
 */
exports.creerNoteCredit = async (req, res) => {
  try {
    const motif = (req.body.motif || '').trim();
    if (!motif) throw new ErreurMetier(422, 'Indiquez le motif de la note de crédit');
    const demandes = Array.isArray(req.body.lignes) ? req.body.lignes : [];

    const resultat = await sequelize.transaction(async (t) => {
      const q = (sql, replacements) =>
        sequelize.query(sql, { replacements, transaction: t, type: QueryTypes.SELECT });

      // 1. Facture d'origine, verrouillée
      const [orig] = await q('SELECT * FROM facture WHERE id_facture = :id FOR UPDATE', { id: req.params.id });
      if (!orig) throw new ErreurMetier(404, 'Facture introuvable');
      if (orig.type_document !== 'facture' || orig.statut_document !== 'emise') {
        throw new ErreurMetier(422, 'Une note de crédit corrige uniquement une facture émise');
      }
      const lignesOrig = await q(
        `SELECT l.*, t.taux FROM ligne_facture l JOIN taux_tva t ON t.id_taux = l.id_taux
         WHERE l.id_facture = :id ORDER BY l.ordre, l.id_ligne_facture`, { id: orig.id_facture });

      // 2. Montant HT à créditer par ligne
      const aCrediter = [];
      for (const d of demandes) {
        const l = lignesOrig.find(x => String(x.id_ligne_facture) === String(d.id_ligne_facture));
        const montant = Math.round(parseFloat(d.montant_ht) * 100) / 100;
        if (!l) throw new ErreurMetier(422, 'Ligne inconnue sur cette facture');
        if (!(montant > 0)) continue;
        if (montant > parseFloat(l.total_ligne)) {
          throw new ErreurMetier(422, `« ${l.intitule} » : on ne peut pas créditer plus que le montant de la ligne (${l.total_ligne} € HT)`);
        }
        aCrediter.push({ ligne: l, montant });
      }
      if (aCrediter.length === 0) throw new ErreurMetier(422, 'Indiquez au moins un montant à créditer');

      const remise = parseFloat(orig.remise || 0);
      const totale = aCrediter.length === lignesOrig.length
        && aCrediter.every(c => c.montant === parseFloat(c.ligne.total_ligne));
      if (remise > 0 && !totale) {
        throw new ErreurMetier(422, 'Facture avec remise : seule une note de crédit totale est possible');
      }

      // Montants : TVA taux par taux, arrondie par taux (comme la facture)
      let ht, tva;
      if (remise > 0) {           // note totale d'une facture remisée : on reprend ses montants
        ht = parseFloat(orig.montant_ht); tva = parseFloat(orig.montant_tva);
      } else {
        const bases = {};
        aCrediter.forEach(c => { bases[c.ligne.taux] = (bases[c.ligne.taux] || 0) + c.montant; });
        ht = 0; tva = 0;
        Object.entries(bases).forEach(([taux, base]) => {
          ht += base; tva += Math.round(base * parseFloat(taux)) / 100;
        });
        ht = Math.round(ht * 100) / 100; tva = Math.round(tva * 100) / 100;
      }
      const ttc = Math.round((ht + tva) * 100) / 100;

      // 3. Numéro continu par année
      const annee = new Date().getFullYear();
      await q("SELECT pg_advisory_xact_lock(hashtext('numero_note_credit'))");
      const [dernier] = await q(
        `SELECT COALESCE(MAX(CAST(SUBSTRING(numero_facture FROM '[0-9]+$') AS INTEGER)), 0) AS n
         FROM facture WHERE numero_facture ~ :motif`, { motif: `^NC-${annee}-[0-9]+$` });
      const numero = `NC-${annee}-${String(dernier.n + 1).padStart(3, '0')}`;

      // 4. Note en brouillon, lignes, puis émission (contrôlée par la base)
      const [note] = await q(
        `INSERT INTO facture (numero_facture, date_emission, date_echeance, montant_ht, montant_tva,
            montant_ttc, montant_restant, remise, id_client, id_utilisateur,
            type_document, type_facture, statut_document, id_facture_corrigee, motif)
         VALUES (:numero, CURRENT_TIMESTAMP, CURRENT_DATE, :ht, :tva, :ttc, 0, :remise,
            :client, :user, 'note_credit', NULL, 'brouillon', :orig, :motif)
         RETURNING *`,
        { numero, ht, tva, ttc, remise: remise > 0 ? remise : 0, client: orig.id_client,
          user: req.user.id_utilisateur, orig: orig.id_facture, motif });
      let ordre = 0;
      for (const c of aCrediter) {
        ordre += 1;
        await q(
          `INSERT INTO ligne_facture (ordre, quantite, prix_unitaire, tva, description_personnalisee,
              id_facture, intitule, id_taux)
           VALUES (:ordre, 1, :montant, :taux, :desc, :note, :intitule, :idTaux)`,
          { ordre, montant: c.montant, taux: c.ligne.taux, desc: `Correction ${orig.numero_facture}`,
            note: note.id_facture, intitule: c.ligne.intitule, idTaux: c.ligne.id_taux });
      }
      await q("UPDATE facture SET statut_document = 'emise' WHERE id_facture = :id", { id: note.id_facture });

      // 5. Écriture comptable automatique
      const numeroEcriture = await comptabiliserFacture(q, note.id_facture, req.user.id_utilisateur);

      // 6. Le client doit moins sur la facture d'origine
      await q(
        `UPDATE facture SET montant_restant = GREATEST(COALESCE(montant_restant, 0) - :ttc, 0)
         WHERE id_facture = :id`, { ttc, id: orig.id_facture });

      return { id_facture: note.id_facture, numero, ht, tva, ttc, ecriture: numeroEcriture, origine: orig.numero_facture };
    });
    // Point 2 : la note émise est archivée (PDF + XML + empreinte). Un échec n'annule pas la note :
    // elle sera archivée à son premier téléchargement.
    try {
      await archiverFacture(resultat.id_facture, req.user.id_utilisateur);
    } catch (e) {
      console.error('Archivage de la note de crédit :', e.message);
    }
    res.status(201).json({
      success: true,
      message: `Note de crédit ${resultat.numero} émise sur ${resultat.origine} (−${resultat.ttc.toFixed(2)} € TVAC)${resultat.ecriture ? ` et comptabilisée (écriture ${resultat.ecriture})` : ''}`,
      data: resultat
    });
  } catch (error) {
    repondreErreur(res, error, 'note de crédit');
  }
};
