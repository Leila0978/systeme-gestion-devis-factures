const { Devis, Client, LigneDevis, Facture } = require('../models');
const transporter = require('../config/email');
const PDFDocument = require('pdfkit');
const { QueryTypes } = require('sequelize');
const { sequelize } = require('../config/database');
const { ErreurMetier, repondreErreur } = require('../utils/erreursMetier');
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

async function generatePDFBuffer(facture, lignes) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 50 });
    const chunks = [];
    doc.on('data', chunk => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    // En-tête entreprise
    doc.fontSize(24).fillColor('#667eea').text('Anneessens & Co', 50, 50);
    doc.fontSize(10).fillColor('#666').text('Solutions Panneaux Solaires', 50, 80);
    doc.text('Place Anneessens 11', 50, 95);
    doc.text('1000 Bruxelles', 50, 110);
    doc.text('TVA: BE0123456789', 50, 125);

    // Titre FACTURE
    doc.fontSize(28).fillColor('#333').text('FACTURE', 400, 50);
    doc.fontSize(10).fillColor('#666').text('No ' + facture.numero_facture, 400, 85);
    doc.text('Date: ' + new Date(facture.date_emission).toLocaleDateString('fr-FR'), 400, 100);
    doc.text('Echeance: ' + new Date(facture.date_echeance).toLocaleDateString('fr-FR'), 400, 115);

    // Ligne séparatrice
    doc.moveTo(50, 160).lineTo(550, 160).stroke('#667eea');

    // Infos client
    doc.fontSize(12).fillColor('#667eea').text('Facture a:', 50, 180);
    doc.fontSize(11).fillColor('#333');
    var clientNom = facture.Client ? facture.Client.nom : '';
    var clientPrenom = facture.Client ? facture.Client.prenom : '';
    doc.text(clientNom + ' ' + clientPrenom, 50, 200);
    if (facture.Client && facture.Client.adresse) doc.text(facture.Client.adresse, 50, 215);
    if (facture.Client && (facture.Client.code_postal || facture.Client.ville)) {
      doc.text((facture.Client.code_postal || '') + ' ' + (facture.Client.ville || ''), 50, 230);
    }
    if (facture.Client && facture.Client.numero_tva) doc.text('TVA: ' + facture.Client.numero_tva, 50, 245);

    // Tableau des produits
    var yPos = 290;
    
    // En-tête tableau
    doc.fillColor('#667eea').rect(50, yPos, 500, 25).fill();
    doc.fillColor('#fff').fontSize(10);
    doc.text('Description', 60, yPos + 8);
    doc.text('Qte', 350, yPos + 8);
    doc.text('Prix unit.', 400, yPos + 8);
    doc.text('Total', 480, yPos + 8);

    yPos += 25;

    // Lignes du tableau
    if (lignes && lignes.length > 0) {
      for (var i = 0; i < lignes.length; i++) {
        var ligne = lignes[i];
        var bgColor = i % 2 === 0 ? '#f9f9f9' : '#ffffff';
        doc.fillColor(bgColor).rect(50, yPos, 500, 25).fill();
        doc.fillColor('#333').fontSize(9);
        
        var description = ligne.description_personnalisee || 'Produit';
        var quantite = parseFloat(ligne.quantite) || 1;
        var prixUnit = parseFloat(ligne.prix_unitaire) || 0;
        var total = quantite * prixUnit;
        
        doc.text(description.substring(0, 50), 60, yPos + 8, { width: 280 });
        doc.text(String(quantite), 355, yPos + 8);
        doc.text(prixUnit.toFixed(2) + ' EUR', 395, yPos + 8);
        doc.text(total.toFixed(2) + ' EUR', 475, yPos + 8);
        yPos += 25;
      }
    } else {
      doc.fillColor('#f9f9f9').rect(50, yPos, 500, 25).fill();
      doc.fillColor('#999').fontSize(9);
      doc.text('Produits selon devis', 60, yPos + 8);
      yPos += 25;
    }

    // Remise si applicable
    if (facture.remise && parseFloat(facture.remise) > 0) {
      yPos += 10;
      doc.fillColor('#ff9800').fontSize(10);
      doc.text('Remise (' + facture.remise + '%):', 380, yPos);
      var montantRemise = parseFloat(facture.montant_ht) * parseFloat(facture.remise) / (100 - parseFloat(facture.remise));
      doc.text('-' + montantRemise.toFixed(2) + ' EUR', 480, yPos);
      yPos += 15;
    }

    // Totaux
    yPos += 10;
    doc.fontSize(10);
    doc.fillColor('#666').text('Total HTVA:', 380, yPos);
    doc.fillColor('#333').text(parseFloat(facture.montant_ht || 0).toFixed(2) + ' EUR', 480, yPos);
    
    yPos += 20;
    doc.fillColor('#666').text('TVA (21%):', 380, yPos);
    doc.fillColor('#333').text(parseFloat(facture.montant_tva || 0).toFixed(2) + ' EUR', 480, yPos);
    
    yPos += 25;
    doc.fillColor('#667eea').rect(370, yPos - 5, 180, 30).fill();
    doc.fillColor('#fff').fontSize(12).text('Total TVAC:', 380, yPos + 3);
    doc.text(parseFloat(facture.montant_ttc || 0).toFixed(2) + ' EUR', 480, yPos + 3);

    // Pied de page
    yPos += 60;
    doc.fillColor('#666').fontSize(9);
    doc.text('Conditions de paiement: 30 jours', 50, yPos);
    doc.text('IBAN: BE00 0000 0000 0000 - BIC: GEBABEBB', 50, yPos + 15);
    doc.text('Merci pour votre confiance!', 50, yPos + 35);

    doc.end();
  });
}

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
      const [deja] = await q(
        `SELECT numero_facture FROM facture
         WHERE id_devis = :id AND type_document = 'facture' AND statut_document = 'emise' LIMIT 1`,
        { id: devis.id_devis });
      if (deja) throw new ErreurMetier(422, `Ce devis est déjà facturé (${deja.numero_facture})`);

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

      // 4. Montants à partir des lignes du devis, TVA taux par taux puis arrondie
      const [calc] = await q(
        `SELECT COALESCE(SUM(base),0) AS ht, COALESCE(SUM(ROUND(base * taux / 100, 2)),0) AS tva
         FROM (SELECT t.taux, SUM(l.total_ligne) AS base
               FROM ligne_devis l JOIN taux_tva t ON t.id_taux = l.id_taux
               WHERE l.id_devis = :id GROUP BY l.id_taux, t.taux) x`,
        { id: devis.id_devis });
      const remise = parseFloat(devis.remise || 0);
      // Sans remise : montants des lignes. Avec remise globale : montants du devis (déjà remisés).
      const ht = remise > 0 ? parseFloat(devis.montant_ht) : parseFloat(calc.ht);
      const tva = remise > 0 ? parseFloat(devis.montant_tva) : parseFloat(calc.tva);
      const ttc = Math.round((ht + tva) * 100) / 100;

      // 3. Facture en brouillon, puis copie des lignes
      const [facture] = await q(
        `INSERT INTO facture (numero_facture, date_emission, date_echeance, montant_ht, montant_tva,
            montant_ttc, montant_restant, remise, id_client, id_devis, id_utilisateur,
            type_document, type_facture, statut_document)
         VALUES (:numero, CURRENT_TIMESTAMP, CURRENT_DATE + 30, :ht, :tva, :ttc, :ttc, :remise,
            :client, :devis, :user, 'facture', 'solde', 'brouillon')
         RETURNING *`,
        { numero, ht, tva, ttc, remise, client: devis.id_client, devis: devis.id_devis,
          user: req.user.id_utilisateur });
      await q(
        `INSERT INTO ligne_facture (ordre, quantite, prix_unitaire, tva, description_personnalisee,
            id_facture, id_prestation, intitule, unite, classification, id_taux)
         SELECT ordre, quantite, prix_unitaire, tva, description_personnalisee,
            :facture, id_prestation, intitule, unite, classification, id_taux
         FROM ligne_devis WHERE id_devis = :devis`,
        { facture: facture.id_facture, devis: devis.id_devis });

      // 5. Émission : le trigger refuse si les montants ne correspondent pas aux lignes
      await q("UPDATE facture SET statut_document = 'emise' WHERE id_facture = :id", { id: facture.id_facture });

      // 6. Écriture comptable automatique, une seule fois par facture
      const [cpt] = await q('SELECT comptabiliser_facture(:facture, :user) AS id_ecriture',
        { facture: facture.id_facture, user: req.user.id_utilisateur });
      const [ecr] = await q('SELECT numero FROM ecriture WHERE id_ecriture = :id', { id: cpt.id_ecriture });

      return { facture: { ...facture, statut_document: 'emise' }, lignes, ecriture: ecr.numero };
    });
  } catch (error) {
    return repondreErreur(res, error, 'conversion facture');
  }

  // E-mail au client, après la transaction (TC-11 : un échec n'annule pas la facture)
  let emailEnvoye = false;
  try {
    const factureComplete = await Facture.findByPk(resultat.facture.id_facture, { include: [{ model: Client }] });
    if (factureComplete && factureComplete.Client && factureComplete.Client.email) {
      const pdfBuffer = await generatePDFBuffer(factureComplete, resultat.lignes);
      await transporter.sendMail({
        from: process.env.EMAIL_FROM || process.env.EMAIL_USER,
        to: factureComplete.Client.email,
        subject: 'Votre facture ' + resultat.facture.numero_facture,
        html: '<p>Bonjour,</p><p>Votre facture est en pièce jointe.</p><p>Montant : '
          + parseFloat(resultat.facture.montant_ttc).toFixed(2) + ' EUR</p>',
        attachments: [{ filename: 'facture-' + resultat.facture.numero_facture + '.pdf',
          content: pdfBuffer, contentType: 'application/pdf' }]
      });
      emailEnvoye = true;
    }
  } catch (emailError) {
    console.error('Erreur envoi email:', emailError.message);
  }

  res.status(201).json({
    success: true,
    message: `Facture ${resultat.facture.numero_facture} émise et comptabilisée (écriture ${resultat.ecriture})`
      + (emailEnvoye ? '' : ' — e-mail non envoyé'),
    data: { ...resultat.facture, numero_ecriture: resultat.ecriture, email_envoye: emailEnvoye }
  });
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
