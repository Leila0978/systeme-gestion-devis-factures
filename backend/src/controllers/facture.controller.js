const { Facture, Client, Devis, LigneDevis } = require('../models');
const PDFDocument = require('pdfkit');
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
    res.json({ success: true, data: factures });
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

    // Lignes du document lui-même (facture ou note de crédit), avec leur taux de TVA.
    // Ancien comportement gardé si le document n'a pas de lignes : lignes du devis associé.
    const estNote = facture.type_document === 'note_credit';
    let lignes = await sequelize.query(
      `SELECT COALESCE(l.intitule, l.description_personnalisee) AS description_personnalisee,
              l.quantite, l.prix_unitaire, l.total_ligne, t.taux
       FROM ligne_facture l JOIN taux_tva t ON t.id_taux = l.id_taux
       WHERE l.id_facture = :id ORDER BY l.ordre, l.id_ligne_facture`,
      { replacements: { id: facture.id_facture }, type: QueryTypes.SELECT });
    let origine = null;
    if (estNote && facture.id_facture_corrigee) {
      [origine] = await sequelize.query('SELECT numero_facture FROM facture WHERE id_facture = :id',
        { replacements: { id: facture.id_facture_corrigee }, type: QueryTypes.SELECT });
    }
    let devisInfo = null;
    if (lignes.length === 0 && facture.id_devis) {
      devisInfo = await Devis.findByPk(facture.id_devis, {
        include: [{ model: LigneDevis }]
      });
      if (devisInfo && devisInfo.LigneDevis) {
        lignes = devisInfo.LigneDevis;
      }
    } else if (facture.id_devis) {
      devisInfo = await Devis.findByPk(facture.id_devis);   // pour la raison de la remise
    }

    const [societe] = await sequelize.query('SELECT * FROM societe ORDER BY id_societe LIMIT 1', { type: QueryTypes.SELECT });
    const soc = societe || {};

    const doc = new PDFDocument({ margin: 50 });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename=${estNote ? 'note-credit' : 'facture'}-${facture.numero_facture}.pdf`);

    doc.pipe(res);
    const titre = estNote ? 'NOTE DE CREDIT' : 'FACTURE';

    // En-tête entreprise
    doc.fontSize(24).fillColor('#667eea').text(soc.nom || 'Anneessens & Co', 50, 50);
    doc.fontSize(10).fillColor('#666').text('Solutions Panneaux Solaires', 50, 80);
    doc.text(soc.adresse || '', 50, 95);
    doc.text(`${soc.code_postal || ''} ${soc.ville || ''}`.trim(), 50, 110);
    doc.text(`TVA: ${soc.numero_tva || ''}`, 50, 125);

    // Titre FACTURE
    if (estNote) doc.fontSize(20).fillColor('#333').text(titre, 330, 55, { width: 220, align: 'right', lineBreak: false });
    else doc.fontSize(28).fillColor('#333').text(titre, 400, 50);
    doc.fontSize(10).fillColor('#666').text(`N° ${facture.numero_facture}`, 400, 85);
    doc.text(`Date: ${new Date(facture.date_emission).toLocaleDateString('fr-FR')}`, 400, 100);
    if (estNote) {
      doc.text(`Corrige la facture: ${origine?.numero_facture || '-'}`, 400, 115);
    } else {
      doc.text(`Echeance: ${new Date(facture.date_echeance).toLocaleDateString('fr-FR')}`, 400, 115);
    }

    // Ligne séparatrice
    doc.moveTo(50, 160).lineTo(550, 160).stroke('#667eea');

    // Infos client
    doc.fontSize(12).fillColor('#667eea').text(estNote ? 'Client:' : 'Facture a:', 50, 180);
    doc.fontSize(11).fillColor('#333');
    doc.text(`${facture.Client?.nom || ''} ${facture.Client?.prenom || ''}`, 50, 200);
    if (facture.Client?.adresse) doc.text(facture.Client.adresse, 50, 215);
    if (facture.Client?.code_postal || facture.Client?.ville) {
      doc.text(`${facture.Client?.code_postal || ''} ${facture.Client?.ville || ''}`, 50, 230);
    }
    if (facture.Client?.numero_tva) doc.text(`TVA: ${facture.Client.numero_tva}`, 50, 245);

    // Tableau des produits
    let yPos = 290;
    if (estNote) {   // motif obligatoire de la note de crédit
      doc.fontSize(10).fillColor('#333').text(`Motif: ${facture.motif || '-'}`, 50, 265, { width: 500 });
    }
    
    // En-tête tableau
    doc.fillColor('#667eea').rect(50, yPos, 500, 25).fill();
    doc.fillColor('#fff').fontSize(10);
    doc.text('Description', 60, yPos + 8);
    doc.text('Qte', 350, yPos + 8);
    doc.text('Prix unit.', 400, yPos + 8);
    doc.text('TVA', 300, yPos + 8);
    doc.text('Total', 480, yPos + 8);

    yPos += 25;

    // Calculer le sous-total (avant remise)
    let sousTotal = 0;

    // Lignes du tableau
    if (lignes.length > 0) {
      lignes.forEach((ligne, index) => {
        const bgColor = index % 2 === 0 ? '#f9f9f9' : '#ffffff';
        doc.fillColor(bgColor).rect(50, yPos, 500, 25).fill();
        doc.fillColor('#333').fontSize(9);
        
        const description = ligne.description_personnalisee || 'Produit';
        const quantite = parseFloat(ligne.quantite) || 1;
        const prixUnit = parseFloat(ligne.prix_unitaire) || 0;
        const total = quantite * prixUnit;
        sousTotal += total;
        
        doc.text(description.substring(0, 40), 60, yPos + 8, { width: 230 });
        if (ligne.taux !== undefined) doc.text(`${parseFloat(ligne.taux)}%`, 300, yPos + 8);
        doc.text(String(quantite), 355, yPos + 8);
        doc.text(`${prixUnit.toFixed(2)} EUR`, 395, yPos + 8);
        doc.text(`${total.toFixed(2)} EUR`, 475, yPos + 8);
        yPos += 25;
      });
    } else {
      doc.fillColor('#f9f9f9').rect(50, yPos, 500, 25).fill();
      doc.fillColor('#999').fontSize(9);
      doc.text('Produits selon devis', 60, yPos + 8);
      yPos += 25;
    }

    // Récupérer la remise (depuis facture ou devis)
    const remise = parseFloat(facture.remise) || (devisInfo ? parseFloat(devisInfo.remise) : 0) || 0;
    const raisonRemise = facture.raison_remise || (devisInfo ? devisInfo.raison_remise : '') || '';

    yPos += 20;
    doc.fontSize(10);

    // Afficher sous-total si remise
    if (remise > 0 && sousTotal > 0) {
      doc.fillColor('#666').text('Sous-total HTVA:', 380, yPos);
      doc.fillColor('#333').text(`${sousTotal.toFixed(2)} EUR`, 480, yPos);
      yPos += 20;

      // Afficher la remise
      const montantRemise = sousTotal * (remise / 100);
      doc.fillColor('#ff9800').text(`Remise (${remise}%):`, 380, yPos);
      doc.fillColor('#ff9800').text(`-${montantRemise.toFixed(2)} EUR`, 480, yPos);
      yPos += 15;
      
      if (raisonRemise) {
        doc.fontSize(8).fillColor('#888').text(`(${raisonRemise})`, 380, yPos);
        yPos += 15;
      }
      yPos += 5;
    }

    // Total HTVA
    doc.fontSize(10);
    doc.fillColor('#666').text('Total HTVA:', 380, yPos);
    doc.fillColor('#333').text(`${parseFloat(facture.montant_ht || 0).toFixed(2)} EUR`, 480, yPos);
    
    // TVA taux par taux (remise répartie sur chaque taux), comme les montants enregistrés
    const bases = {};
    lignes.forEach(l => {
      if (l.taux === undefined) return;
      const t = parseFloat(l.taux);
      bases[t] = (bases[t] || 0) + parseFloat(l.total_ligne ?? (l.quantite * l.prix_unitaire));
    });
    const tauxListe = Object.keys(bases).map(Number).sort((a, b) => b - a);
    if (tauxListe.length <= 1) {
      yPos += 20;
      doc.fillColor('#666').text(tauxListe.length ? `TVA (${tauxListe[0]}%):` : 'TVA:', 380, yPos);
      doc.fillColor('#333').text(`${parseFloat(facture.montant_tva || 0).toFixed(2)} EUR`, 480, yPos);
    } else {
      tauxListe.forEach(t => {
        const base = Math.round(bases[t] * (1 - remise / 100) * 100) / 100;
        yPos += 20;
        doc.fillColor('#666').text(`TVA ${t}% sur ${base.toFixed(2)}:`, 290, yPos, { width: 185, align: 'right' });
        doc.fillColor('#333').text(`${(Math.round(base * t) / 100).toFixed(2)} EUR`, 480, yPos);
      });
    }
    
    yPos += 25;
    doc.fillColor('#667eea').rect(370, yPos - 5, 180, 30).fill();
    doc.fillColor('#fff').fontSize(12).text(estNote ? 'Credit TVAC:' : 'Total TVAC:', 380, yPos + 3);
    doc.text(`${parseFloat(facture.montant_ttc || 0).toFixed(2)} EUR`, 480, yPos + 3);

    // Pied de page
    yPos += 60;
    doc.fillColor('#666').fontSize(9);
    if (estNote) {
      doc.text(`Ce montant est deduit de la facture ${origine?.numero_facture || ''}.`, 50, yPos);
    } else {
      doc.text('Conditions de paiement: 30 jours', 50, yPos);
      doc.text(soc.iban ? `IBAN: ${soc.iban}` : 'IBAN: non renseigné', 50, yPos + 15);
      doc.text('Merci pour votre confiance!', 50, yPos + 35);
    }

    doc.end();

  } catch (error) {
    console.error('Erreur PDF:', error);
    res.status(500).json({ success: false, message: error.message });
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

      return { numero, ht, tva, ttc, ecriture: numeroEcriture, origine: orig.numero_facture };
    });
    res.status(201).json({
      success: true,
      message: `Note de crédit ${resultat.numero} émise sur ${resultat.origine} (−${resultat.ttc.toFixed(2)} € TVAC)${resultat.ecriture ? ` et comptabilisée (écriture ${resultat.ecriture})` : ''}`,
      data: resultat
    });
  } catch (error) {
    repondreErreur(res, error, 'note de crédit');
  }
};
