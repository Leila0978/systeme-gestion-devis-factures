const { Devis, Client, LigneDevis, Facture } = require('../models');
const transporter = require('../config/email');
const { pdfFacture } = require('../utils/pdfFacture');
const { archiverFacture } = require('../utils/archivage');
const { QueryTypes } = require('sequelize');
const { sequelize } = require('../config/database');
const { ErreurMetier, repondreErreur } = require('../utils/erreursMetier');
const { comptabiliserFacture } = require('../modules/comptabilite');
const { filtreClient, ficheClientDe, refusAutreClient } = require('../permissions/proprietaire');

exports.getAllDevis = async (req, res) => {
  try {
    // Client : seulement SES devis (filtre dans la requête à la base)
    const idClient = await filtreClient(req.user, 'devis');
    const devis = await Devis.findAll({
      where: idClient === null ? {} : { id_client: idClient },
      include: [{ model: Client }, { model: LigneDevis }],
      order: [['date_creation', 'DESC']]
    });
    res.json({ success: true, data: devis });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

exports.getDevisById = async (req, res) => {
  try {
    const devis = await Devis.findByPk(req.params.id, {
      include: [{ model: Client }, { model: LigneDevis }]
    });
    if (!devis) return res.status(404).json({ success: false, message: 'Devis non trouve' });
    const idClient = await filtreClient(req.user, 'devis');
    if (idClient !== null && devis.id_client !== idClient) return refusAutreClient(res);
    res.json({ success: true, data: devis });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// Taux de TVA proposés sur une ligne (régime normal : 21, 12, 6, 0 %)
exports.listerTaux = async (req, res) => {
  try {
    const taux = await sequelize.query(
      `SELECT id_taux, taux, libelle FROM taux_tva WHERE regime = 'normal' ORDER BY taux DESC`,
      { type: QueryTypes.SELECT });
    res.json({ success: true, data: taux });
  } catch (error) {
    repondreErreur(res, error, 'liste des taux');
  }
};

// Recalcule les totaux du devis à partir de ses lignes :
// TVA taux par taux, arrondie au centime ; une remise globale est répartie au prorata de chaque taux.
async function recalculerTotaux(idDevis, transaction) {
  await sequelize.query(
    `UPDATE devis d SET montant_ht = x.ht, montant_tva = x.tva, montant_ttc = x.ht + x.tva
     FROM (SELECT COALESCE(SUM(base_r), 0) AS ht, COALESCE(SUM(ROUND(base_r * taux / 100, 2)), 0) AS tva
           FROM (SELECT t.taux,
                        ROUND(SUM(l.total_ligne) * (1 - COALESCE(dv.remise, 0) / 100), 2) AS base_r
                 FROM ligne_devis l
                 JOIN taux_tva t ON t.id_taux = l.id_taux
                 JOIN devis dv ON dv.id_devis = l.id_devis
                 WHERE l.id_devis = :id
                 GROUP BY l.id_taux, t.taux, dv.remise) y) x
     WHERE d.id_devis = :id`,
    { replacements: { id: idDevis }, transaction });
}

// Retrouve le taux choisi pour une ligne ; par défaut 21 %.
async function tauxDeLaLigne(idTaux, transaction) {
  const [t] = await sequelize.query(
    idTaux
      ? `SELECT id_taux, taux FROM taux_tva WHERE id_taux = :id AND regime = 'normal'`
      : `SELECT id_taux, taux FROM taux_tva WHERE regime = 'normal' AND taux = 21`,
    { replacements: { id: idTaux }, type: QueryTypes.SELECT, transaction });
  if (!t) throw new ErreurMetier(422, 'Taux de TVA inconnu');
  return t;
}

exports.createDevis = async (req, res) => {
  try {
    const { lignes, notes } = req.body;
    if (!Array.isArray(lignes) || lignes.length === 0) {
      throw new ErreurMetier(422, 'Le devis doit contenir au moins une ligne');
    }
    let client = await ficheClientDe(req.user);
    if (!client && req.user.role !== 'client' && req.body.id_client) {
      client = await Client.findByPk(req.body.id_client);
    }
    if (!client && req.user.role !== 'client') {
      throw new ErreurMetier(422, 'Choisissez le client du devis');
    }
    if (!client) {
      client = await Client.create({
        nom: req.user.nom || 'Client',
        prenom: req.user.prenom || '',
        email: req.user.email,
        id_utilisateur: req.user.id_utilisateur,
        type_client: 'particulier'
      });
    }
    const devis = await sequelize.transaction(async (t) => {
      const lastDevis = await Devis.findOne({ order: [['id_devis', 'DESC']], transaction: t });
      const nextNum = (lastDevis ? lastDevis.id_devis : 0) + 1;
      const numeroDevis = 'DEV-' + new Date().getFullYear() + '-' + String(nextNum).padStart(4, '0');
      const d = await Devis.create({
        numero_devis: numeroDevis,
        id_client: client.id_client,
        date_validite: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
        id_utilisateur: req.user.id_utilisateur,
        statut: 'brouillon',
        notes: notes || ''
      }, { transaction: t });
      let ordre = 0;
      for (const ligne of lignes) {
        ordre += 1;
        // Le client demande un devis : c'est l'admin qui choisit ensuite le taux de chaque ligne.
        const taux = await tauxDeLaLigne(req.user.role === 'client' ? null : ligne.id_taux, t);
        await LigneDevis.create({
          id_devis: d.id_devis,
          ordre,
          description_personnalisee: ligne.description_personnalisee || 'Produit',
          quantite: ligne.quantite || 1,
          prix_unitaire: ligne.prix_unitaire || 0,
          tva: taux.taux,
          id_taux: taux.id_taux
        }, { transaction: t });
      }
      await recalculerTotaux(d.id_devis, t);
      return d;
    });
    await devis.reload();
    res.status(201).json({ success: true, message: 'Devis créé', data: devis });
  } catch (error) {
    repondreErreur(res, error, 'création devis');
  }
};

// L'admin change le taux d'une ligne d'un devis pas encore accepté
// (la base refuse si le devis est accepté : ses postes sont figés).
exports.changerTauxLigne = async (req, res) => {
  try {
    await sequelize.transaction(async (t) => {
      const [ligne] = await sequelize.query(
        'SELECT id_ligne_devis FROM ligne_devis WHERE id_ligne_devis = :ligne AND id_devis = :devis',
        { replacements: { ligne: req.params.idLigne, devis: req.params.id }, type: QueryTypes.SELECT, transaction: t });
      if (!ligne) throw new ErreurMetier(404, 'Ligne de devis introuvable');
      const taux = await tauxDeLaLigne(req.body.id_taux, t);
      await sequelize.query(
        'UPDATE ligne_devis SET id_taux = :idTaux, tva = :taux WHERE id_ligne_devis = :ligne',
        { replacements: { idTaux: taux.id_taux, taux: taux.taux, ligne: req.params.idLigne }, transaction: t });
      await recalculerTotaux(req.params.id, t);
    });
    const devis = await Devis.findByPk(req.params.id, { include: [{ model: Client }, { model: LigneDevis }] });
    res.json({ success: true, message: 'Taux de TVA modifié', data: devis });
  } catch (error) {
    repondreErreur(res, error, 'changement de taux');
  }
};

exports.updateDevis = async (req, res) => {
  try {
    const devis = await Devis.findByPk(req.params.id);
    if (!devis) return res.status(404).json({ success: false, message: 'Devis non trouve' });
    // Demande du prof : un devis accepté ne se modifie plus, même ses notes (on fait un avenant)
    if (devis.statut === 'accepte') {
      return res.status(422).json({ success: false, message: 'Un devis accepté ne se modifie pas (créer un avenant)' });
    }
    await devis.update(req.body);
    res.json({ success: true, message: 'Devis mis a jour', data: devis });
  } catch (error) {
    repondreErreur(res, error, 'modification devis');
  }
};

exports.updateStatut = async (req, res) => {
  try {
    const STATUTS = ['brouillon', 'envoye', 'accepte', 'refuse', 'expire'];
    if (!STATUTS.includes(req.body.statut)) {
      return res.status(400).json({ success: false, message: 'Statut inconnu : ' + req.body.statut });
    }
    // Demande du prof : l'admin envoie le devis, c'est le client qui l'accepte ou le refuse
    if (['accepte', 'refuse'].includes(req.body.statut)) {
      return res.status(403).json({ success: false, code: 'ACCES_REFUSE',
        message: "C'est le client qui accepte ou refuse le devis. Envoyez-lui le devis." });
    }
    const devis = await Devis.findByPk(req.params.id);
    if (!devis) return res.status(404).json({ success: false, message: 'Devis non trouve' });
    // Le trigger de la base enregistre date_acceptation et fige le devis accepté (A.2.2)
    await devis.update({ statut: req.body.statut });
    await devis.reload();
    res.json({ success: true, message: 'Statut mis a jour', data: devis });
  } catch (error) {
    repondreErreur(res, error, 'statut devis');
  }
};

/**
 * Réponse du client à un devis (demande du prof) : PATCH /api/devis/:id/reponse { decision }
 *   1. décision « accepte » ou « refuse », sinon 422 ;
 *   2. le devis doit appartenir au client connecté, sinon 403 ;
 *   3. le devis doit avoir été envoyé par l'entreprise (statut « envoye »), sinon 422 ;
 *   4. le devis ne doit pas être expiré (date de validité dépassée), sinon 422.
 * Le trigger de la base enregistre date_acceptation et fige le devis accepté.
 */
exports.repondreDevis = async (req, res) => {
  try {
    const decision = req.body.decision;
    if (!['accepte', 'refuse'].includes(decision)) {
      throw new ErreurMetier(422, "Réponse attendue : « accepte » ou « refuse »");
    }
    const devis = await Devis.findByPk(req.params.id);
    if (!devis) return res.status(404).json({ success: false, message: 'Devis non trouve' });
    const fiche = await ficheClientDe(req.user);
    if (!fiche || fiche.id_client !== devis.id_client) return refusAutreClient(res);
    if (devis.statut !== 'envoye') {
      throw new ErreurMetier(422, "Seul un devis envoyé par l'entreprise peut être accepté ou refusé");
    }
    const finValidite = new Date(devis.date_validite);
    finValidite.setHours(23, 59, 59, 999);
    if (finValidite < new Date()) throw new ErreurMetier(422, 'Ce devis a expiré : demandez un nouveau devis');
    await devis.update({ statut: decision });
    await devis.reload();
    res.json({ success: true,
      message: decision === 'accepte' ? 'Devis accepté : merci !' : 'Devis refusé',
      data: devis });
  } catch (error) {
    repondreErreur(res, error, 'réponse au devis');
  }
};

// Appliquer une remise sur un devis
exports.appliquerRemise = async (req, res) => {
  try {
    const { remise, raison_remise } = req.body;
    const devis = await Devis.findByPk(req.params.id, {
      include: [{ model: LigneDevis }]
    });
    
    if (!devis) {
      return res.status(404).json({ success: false, message: 'Devis non trouve' });
    }

    const pourcentageRemise = parseFloat(remise) || 0;
    if (pourcentageRemise < 0 || pourcentageRemise > 100) {
      throw new ErreurMetier(422, 'La remise doit être comprise entre 0 et 100 %');
    }
    await sequelize.transaction(async (t) => {
      await devis.update({ remise: pourcentageRemise, raison_remise: raison_remise || '' }, { transaction: t });
      // Remise répartie au prorata de chaque taux, puis TVA taux par taux
      await recalculerTotaux(devis.id_devis, t);
    });
    await devis.reload();

    res.json({ 
      success: true, 
      message: `Remise de ${pourcentageRemise}% appliquee`, 
      data: devis 
    });
  } catch (error) {
    repondreErreur(res, error, 'application remise');
  }
};

/**
 * Conversion d'un devis accepté en facture — chaîne devis → facture → écriture.
 * Tout se fait dans UNE transaction : si une étape échoue, rien n'est enregistré.
 *   1. le devis doit être accepté et pas encore facturé ;
 *   2. numéro continu par année (F-AAAA-nnn, comme le scénario du prof), sans trou ni doublon ;
 *   3. facture créée en brouillon, lignes copiées du devis (avec leur taux) ;
 *   4. montants recalculés à partir des lignes, TVA taux par taux (règle A.3.1) ;
 *   5. émission (les triggers de la partie 2 contrôlent montants et reste à facturer) ;
 *   6. écriture VEN validée par comptabiliser_facture() (400 D / 700 C / 451 C).
 * L'e-mail est envoyé après la transaction : son échec n'annule pas la facture.
 */
// Reste à facturer d'un devis accepté (≠ reste à payer) et factures déjà émises dessus
exports.resteAFacturer = async (req, res) => {
  try {
    const [r] = await sequelize.query(
      `SELECT devis_ttc, avenants_ttc, net_facture, devis_ttc + avenants_ttc - net_facture AS reste
       FROM v_reste_a_facturer WHERE id_devis = :id`,
      { replacements: { id: req.params.id }, type: QueryTypes.SELECT });
    const factures = await sequelize.query(
      `SELECT numero_facture, type_document, type_facture, pourcentage, montant_ttc, montant_restant, statut_paiement
       FROM facture WHERE id_devis = :id AND statut_document = 'emise' ORDER BY date_emission, id_facture`,
      { replacements: { id: req.params.id }, type: QueryTypes.SELECT });
    res.json({ success: true, data: { ...(r || { reste: 0 }), factures } });
  } catch (error) {
    repondreErreur(res, error, 'reste à facturer');
  }
};

exports.convertirEnFacture = async (req, res) => {
  let resultat;
  try {
    resultat = await sequelize.transaction(async (t) => {
      const q = (sql, replacements) =>
        sequelize.query(sql, { replacements, transaction: t, type: QueryTypes.SELECT });

      // 1. Devis verrouillé : deux conversions simultanées passent l'une après l'autre
      const [devis] = await q('SELECT * FROM devis WHERE id_devis = :id FOR UPDATE', { id: req.params.id });
      if (!devis) throw new ErreurMetier(404, 'Devis non trouvé');
      if (devis.statut !== 'accepte') {
        throw new ErreurMetier(422, "Le devis doit être accepté avant d'être facturé");
      }
      // Type de facture demandé : acompte ou avancement (un pourcentage du devis) ou solde (le reste)
      const type = ['acompte', 'avancement', 'solde'].includes(req.body.type) ? req.body.type : 'solde';
      const pct = parseFloat(req.body.pourcentage);
      if (type !== 'solde' && !(pct > 0 && pct < 100)) {
        throw new ErreurMetier(422, 'Indiquez un pourcentage entre 0 et 100 %');
      }
      const [reste] = await q(
        `SELECT devis_ttc + avenants_ttc - net_facture AS reste FROM v_reste_a_facturer WHERE id_devis = :id`,
        { id: devis.id_devis });
      if (!reste || parseFloat(reste.reste) <= 0) {
        throw new ErreurMetier(422, 'Ce devis est entièrement facturé : il ne reste rien à facturer');
      }

      const lignes = await q('SELECT * FROM ligne_devis WHERE id_devis = :id ORDER BY ordre, id_ligne_devis',
        { id: devis.id_devis });
      if (lignes.length === 0) throw new ErreurMetier(422, 'Le devis ne contient aucune ligne');

      // 2. Numéro continu par année : un verrou empêche deux factures de prendre le même numéro
      const annee = new Date().getFullYear();
      await q("SELECT pg_advisory_xact_lock(hashtext('numero_facture'))");
      const [dernier] = await q(
        `SELECT COALESCE(MAX(CAST(SUBSTRING(numero_facture FROM '[0-9]+$') AS INTEGER)), 0) AS n
         FROM facture WHERE numero_facture ~ :motif`,
        { motif: `^F-${annee}-[0-9]+$` });
      const numero = `F-${annee}-${String(dernier.n + 1).padStart(3, '0')}`;

      // 4. Lignes et montants de la facture, TVA taux par taux puis arrondie (règle A.3.1)
      const centimes = (v) => Math.round(parseFloat(v) * 100);
      const [{ n: nbEmises }] = await q(
        `SELECT COUNT(*)::INT AS n FROM facture WHERE id_devis = :id AND statut_document = 'emise'`,
        { id: devis.id_devis });
      // Base HT du devis par taux (remise globale répartie au prorata de chaque taux)
      const bases = await q(
        `SELECT l.id_taux, t.taux, ROUND(SUM(l.total_ligne) * (1 - COALESCE(d.remise, 0) / 100), 2) AS base
         FROM ligne_devis l JOIN taux_tva t ON t.id_taux = l.id_taux JOIN devis d ON d.id_devis = l.id_devis
         WHERE l.id_devis = :id GROUP BY l.id_taux, t.taux, d.remise ORDER BY t.taux DESC`,
        { id: devis.id_devis });

      let copierLignesDuDevis = false;
      let parTaux = [];                 // [{ id_taux, taux, base (centimes), libelle }]
      if (type === 'solde' && nbEmises === 0) {
        copierLignesDuDevis = true;     // facture unique : on reprend le détail des lignes du devis
      } else if (type !== 'solde') {
        const mot = type === 'acompte' ? 'Acompte' : 'Avancement';
        parTaux = bases.map((b) => ({ id_taux: b.id_taux, taux: parseFloat(b.taux),
          base: Math.round(centimes(b.base) * pct / 100),
          libelle: `${mot} ${pct} % sur ${devis.numero_devis} (TVA ${parseFloat(b.taux)} %)` }));
      } else {
        // Solde après acompte ou avancement : par taux, base du devis − déjà facturé (+ notes de crédit)
        const factures = await q(
          `SELECT lf.id_taux, SUM(CASE WHEN f.type_document = 'facture' THEN lf.total_ligne ELSE -lf.total_ligne END) AS base
           FROM ligne_facture lf JOIN facture f ON f.id_facture = lf.id_facture
           WHERE f.id_devis = :id AND f.statut_document = 'emise' GROUP BY lf.id_taux`,
          { id: devis.id_devis });
        parTaux = bases.map((b) => {
          const deja = factures.find((x) => x.id_taux === b.id_taux);
          return { id_taux: b.id_taux, taux: parseFloat(b.taux),
            base: centimes(b.base) - (deja ? centimes(deja.base) : 0),
            libelle: `Solde de ${devis.numero_devis} (TVA ${parseFloat(b.taux)} %)` };
        }).filter((l) => l.base > 0);
      }

      let ht; let tva; let remise = 0;
      if (copierLignesDuDevis) {
        const [calc] = await q(
          `SELECT COALESCE(SUM(base),0) AS ht, COALESCE(SUM(ROUND(base * taux / 100, 2)),0) AS tva
           FROM (SELECT t.taux, SUM(l.total_ligne) AS base
                 FROM ligne_devis l JOIN taux_tva t ON t.id_taux = l.id_taux
                 WHERE l.id_devis = :id GROUP BY l.id_taux, t.taux) x`,
          { id: devis.id_devis });
        remise = parseFloat(devis.remise || 0);
        // Sans remise : montants des lignes. Avec remise globale : montants du devis (déjà remisés).
        ht = remise > 0 ? parseFloat(devis.montant_ht) : parseFloat(calc.ht);
        tva = remise > 0 ? parseFloat(devis.montant_tva) : parseFloat(calc.tva);
      } else {
        if (parTaux.length === 0) throw new ErreurMetier(422, 'Il ne reste rien à facturer sur ce devis');
        ht = parTaux.reduce((s, l) => s + l.base, 0) / 100;
        tva = parTaux.reduce((s, l) => s + Math.round(l.base * l.taux / 100), 0) / 100;
      }
      // Solde après acompte/avancement : TVA du solde = TVA du devis − TVA déjà facturée.
      // Arrondir la TVA sur chaque facture peut laisser 1 centime d'écart par taux avec le devis :
      // l'écart est gardé dans ajustement_tva (accepté par la base pour un solde uniquement).
      let ajustement = 0;
      if (!copierLignesDuDevis && type === 'solde') {
        const ecart = Math.round(parseFloat(reste.reste) * 100) - Math.round(ht * 100) - Math.round(tva * 100);
        if (ecart !== 0 && Math.abs(ecart) <= parTaux.length) {
          ajustement = ecart / 100;
          tva = Math.round(tva * 100 + ecart) / 100;
        }
      }
      const ttc = Math.round((ht + tva) * 100) / 100;

      // 3. Facture en brouillon, puis ses lignes
      const [facture] = await q(
        `INSERT INTO facture (numero_facture, date_emission, date_echeance, montant_ht, montant_tva,
            montant_ttc, montant_restant, remise, id_client, id_devis, id_utilisateur,
            type_document, type_facture, pourcentage, statut_document, ajustement_tva)
         VALUES (:numero, CURRENT_TIMESTAMP, CURRENT_DATE + 30, :ht, :tva, :ttc, :ttc, :remise,
            :client, :devis, :user, 'facture', :type, :pct, 'brouillon', :ajustement)
         RETURNING *`,
        { numero, ht, tva, ttc, remise, client: devis.id_client, devis: devis.id_devis,
          user: req.user.id_utilisateur, type, pct: type === 'solde' ? null : pct, ajustement });
      let lignesPdf = lignes;
      if (copierLignesDuDevis) {
        await q(
          `INSERT INTO ligne_facture (ordre, quantite, prix_unitaire, tva, description_personnalisee,
              id_facture, id_prestation, intitule, unite, classification, id_taux)
           SELECT ordre, quantite, prix_unitaire, tva, description_personnalisee,
              :facture, id_prestation, intitule, unite, classification, id_taux
           FROM ligne_devis WHERE id_devis = :devis`,
          { facture: facture.id_facture, devis: devis.id_devis });
      } else {
        let ordre = 0;
        for (const l of parTaux) {
          ordre += 1;
          await q(
            `INSERT INTO ligne_facture (ordre, quantite, prix_unitaire, tva, description_personnalisee,
                intitule, id_facture, id_taux)
             VALUES (:ordre, 1, :prix, :taux, :libelle, :libelle, :facture, :id_taux)`,
            { ordre, prix: l.base / 100, taux: l.taux, libelle: l.libelle, facture: facture.id_facture, id_taux: l.id_taux });
        }
        lignesPdf = parTaux.map((l) => ({ description_personnalisee: l.libelle, quantite: 1, prix_unitaire: l.base / 100 }));
      }

      // 5. Émission : le trigger refuse si les montants ne correspondent pas aux lignes
      await q("UPDATE facture SET statut_document = 'emise' WHERE id_facture = :id", { id: facture.id_facture });

      // 6. Écriture comptable automatique, une seule fois par facture
      const numeroEcriture = await comptabiliserFacture(q, facture.id_facture, req.user.id_utilisateur);

      return { facture: { ...facture, statut_document: 'emise' }, lignes: lignesPdf, ecriture: numeroEcriture };
    });
  } catch (error) {
    return repondreErreur(res, error, 'conversion facture');
  }

  // Point 2 : la facture émise est archivée (PDF + XML + empreinte SHA-256).
  // Un échec n'annule pas la facture : elle sera archivée à son premier téléchargement.
  let archive = null;
  try {
    archive = await archiverFacture(resultat.facture.id_facture, req.user.id_utilisateur);
  } catch (e) {
    console.error('Archivage de la facture :', e.message);
  }
  // Réponse tout de suite : la facture est émise, comptabilisée et archivée.
  // L'e-mail au client part ENSUITE, en arrière-plan (TC-11 : un échec n'annule pas la facture,
  // et un serveur e-mail lent ou bloqué ne fait plus attendre l'écran « Émission en cours… »).
  const emailPrevu = Boolean(process.env.EMAIL_USER && process.env.EMAIL_PASSWORD);
  res.status(201).json({
    success: true,
    message: resultat.ecriture
      ? `Facture ${resultat.facture.numero_facture} émise et comptabilisée (écriture ${resultat.ecriture})`
      : `Facture ${resultat.facture.numero_facture} émise`,
    data: { ...resultat.facture, numero_ecriture: resultat.ecriture, email_envoye: emailPrevu ? 'en_cours' : false }
  });

  if (!emailPrevu) return;
  (async () => {
    const factureComplete = await Facture.findByPk(resultat.facture.id_facture, { include: [{ model: Client }] });
    if (!factureComplete || !factureComplete.Client || !factureComplete.Client.email) return;
    // Le PDF archivé : exactement le même que le téléchargement
    const pdfBuffer = archive ? archive.pdf : await pdfFacture(factureComplete.id_facture);
    await transporter.sendMail({
      from: process.env.EMAIL_FROM || process.env.EMAIL_USER,
      to: factureComplete.Client.email,
      subject: 'Votre facture ' + resultat.facture.numero_facture,
      html: '<p>Bonjour,</p><p>Votre facture est en pièce jointe.</p><p>Montant : '
        + parseFloat(resultat.facture.montant_ttc).toFixed(2).replace('.', ',') + ' €</p>',
      attachments: [{ filename: 'facture-' + resultat.facture.numero_facture + '.pdf',
        content: pdfBuffer, contentType: 'application/pdf' }]
    });
  })().catch((e) => console.error('Erreur envoi email:', e.message));
};

exports.deleteDevis = async (req, res) => {
  try {
    const devis = await Devis.findByPk(req.params.id);
    if (!devis) return res.status(404).json({ success: false, message: 'Devis non trouve' });
    if (devis.statut === 'accepte') {
      return res.status(422).json({ success: false, message: 'Un devis accepté ne se supprime pas' });
    }
    await LigneDevis.destroy({ where: { id_devis: req.params.id } });
    await devis.destroy();
    res.json({ success: true, message: 'Devis supprime' });
  } catch (error) {
    repondreErreur(res, error, 'suppression devis');
  }
};

module.exports = exports;
