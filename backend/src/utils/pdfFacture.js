/**
 * PDF d'une facture ou d'une note de crédit — un seul modèle, utilisé :
 *   - au téléchargement (GET /api/factures/:id/pdf)
 *   - en pièce jointe de l'e-mail envoyé quand un devis est facturé
 * Toutes les données viennent de la base (facture, ses lignes avec leur taux, client, société),
 * comme le XML PEPPOL : le PDF et le XML disent la même chose.
 *
 * Mise en page A4, couleurs de la charte (marine, bleu, soleil), montants au format belge (1 210,00 €).
 */
const PDFDocument = require('pdfkit');
const { QueryTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const C = {
  marine: '#0E2A4A', bleu: '#1A6AD6', bleuClair: '#2E95E3', soleil: '#FDC232', orange: '#FF8A00',
  texte2: '#5B6B7E', bord: '#E3E7EC', fond: '#F6F7F4', creme: '#FBF4E3', ciel: '#B9DAF0',
};
const MARGE = 48;
const LARGEUR = 595.28 - 2 * MARGE;   // A4

// 1 210,00 € (espace normale : les polices PDF standard n'ont pas l'espace fine)
function euro(v) {
  const n = Math.round((parseFloat(v) || 0) * 100) / 100;
  const [ent, dec] = Math.abs(n).toFixed(2).split('.');
  return `${n < 0 ? '-' : ''}${ent.replace(/\B(?=(\d{3})+(?!\d))/g, ' ')},${dec} €`;
}
const nombre = (v) => String(parseFloat(v) || 0).replace('.', ',');
const pct = (v) => `${nombre(v)} %`;
const dateFr = (d) => (d ? new Date(d).toLocaleDateString('fr-BE', { timeZone: 'Europe/Brussels' }) : '—');
const nEntreprise = (n) => (n && /^\d{10}$/.test(n) ? `${n.slice(0, 4)}.${n.slice(4, 7)}.${n.slice(7)}` : n || '');
const ibanLisible = (i) => (i ? String(i).replace(/\s/g, '').replace(/(.{4})/g, '$1 ').trim() : '');

/**
 * Communication structurée belge (+++123/4567/89012+++) calculée à partir du numéro de facture :
 * 10 chiffres + clé modulo 97. Le client la recopie dans son virement : le paiement se rapproche tout seul.
 */
function communicationStructuree(numero) {
  const chiffres = String(numero || '').replace(/\D/g, '').slice(-10).padStart(10, '0');
  const cle = Number(BigInt(chiffres) % 97n) || 97;
  const s = chiffres + String(cle).padStart(2, '0');
  return `+++${s.slice(0, 3)}/${s.slice(3, 7)}/${s.slice(7)}+++`;
}

// Logo (même dessin que components/LogoIcone.js du frontend), en vectoriel
function logo(doc, x, y, taille) {
  const k = taille / 100;
  doc.save().translate(x, y).scale(k);
  doc.path('M6 104V50a44 44 0 0 1 88 0v54a4 4 0 0 1-4 4H10a4 4 0 0 1-4-4z').lineWidth(2.5).fillAndStroke('#FBF2DC', C.ciel);
  doc.circle(66, 34, 12).fill(C.soleil);
  doc.lineWidth(4).lineCap('round').strokeColor(C.orange);
  [['M64 13l1.5 5'], ['M79 16l-3 4.5'], ['M88 31l-5.5 1.5'], ['M85 46l-4.5-2.5'], ['M47 21l4.5 2.5']].forEach(([p]) => doc.path(p).stroke());
  doc.path('M27 56h46l10 30H17z').fill(C.bleuClair);
  doc.path('M29 58h13.5l-1.5 13H24.5z M58 58h13l4.5 13H59.5z M41 71h18.5l1.5 13H39.5z').fill(C.bleu);
  doc.lineWidth(2.6).strokeColor('#FFFFFF').path('M43 58l-3 26M57.5 58l3 26M22 71h56').stroke();
  doc.lineWidth(4).lineJoin('round').strokeColor(C.marine).path('M27 56h46l10 30H17z').stroke();
  doc.path('M41 86l-3 12M59 86l3 12M30 98h40').stroke();
  doc.restore();
}

async function lireDonnees(idFacture) {
  const q = (sql, replacements) => sequelize.query(sql, { replacements, type: QueryTypes.SELECT });
  const [f] = await q('SELECT * FROM facture WHERE id_facture = :id', { id: idFacture });
  if (!f) return null;
  const [client] = await q('SELECT * FROM client WHERE id_client = :id', { id: f.id_client });
  const [societe] = await q('SELECT * FROM societe ORDER BY id_societe LIMIT 1');
  let lignes = await q(
    `SELECT COALESCE(l.intitule, l.description_personnalisee) AS description, l.quantite, l.prix_unitaire,
            COALESCE(l.total_ligne, l.quantite * l.prix_unitaire) AS total, COALESCE(t.taux, l.tva) AS taux
     FROM ligne_facture l LEFT JOIN taux_tva t ON t.id_taux = l.id_taux
     WHERE l.id_facture = :id ORDER BY l.ordre, l.id_ligne_facture`, { id: idFacture });
  let devis = null;
  if (f.id_devis) {
    [devis] = await q('SELECT numero_devis, remise FROM devis WHERE id_devis = :id', { id: f.id_devis });
    if (lignes.length === 0) {   // anciennes factures sans lignes : lignes du devis
      lignes = await q(
        `SELECT description_personnalisee AS description, quantite, prix_unitaire,
                quantite * prix_unitaire AS total, tva AS taux
         FROM ligne_devis WHERE id_devis = :id ORDER BY 1`, { id: f.id_devis });
    }
  }
  let origine = null;
  if (f.id_facture_corrigee) {
    [origine] = await q('SELECT numero_facture, date_emission FROM facture WHERE id_facture = :id', { id: f.id_facture_corrigee });
  }
  return { f, client: client || {}, soc: societe || {}, lignes, devis, origine };
}

function dessiner(doc, { f, client, soc, lignes, devis, origine }) {
  const estNote = f.type_document === 'note_credit';
  const brouillon = f.statut_document === 'brouillon';
  const signe = estNote ? -1 : 1;
  const X = MARGE;
  const droite = MARGE + LARGEUR;

  // ---------------------------------------------------------------- bandeau soleil (+ filigrane d'un brouillon)
  doc.rect(0, 0, 595.28, 6).fill(C.soleil);
  if (brouillon) {
    doc.save().rotate(-30, { origin: [297, 470] }).fillColor('#EEF0F3').font('Helvetica-Bold').fontSize(78)
      .text('BROUILLON', 40, 440, { width: 520, align: 'center', lineBreak: false }).restore();
  }

  // ---------------------------------------------------------------- émetteur
  logo(doc, X, 34, 46);
  doc.fillColor(C.marine).font('Helvetica-Bold').fontSize(20).text((soc.nom || 'Anneessens & Co').toUpperCase(), X + 56, 40, { characterSpacing: 0.5 });
  doc.fillColor(C.texte2).font('Helvetica').fontSize(8).text('SOLUTIONS SOLAIRES', X + 57, 63, { characterSpacing: 2 });
  doc.fontSize(8.5).fillColor(C.texte2);
  const adresseSoc = [soc.rue || soc.adresse, `${soc.code_postal || ''} ${soc.ville || ''}`.trim()].filter(Boolean).join(' · ');
  doc.text(adresseSoc, X + 57, 77);
  doc.text(`TVA ${soc.numero_tva || ''}${soc.email ? ` · ${soc.email}` : ''}`, X + 57, 89);

  // ---------------------------------------------------------------- titre et références
  const titre = estNote ? 'Note de crédit' : 'Facture';
  doc.fillColor(C.marine).font('Helvetica-Bold').fontSize(26).text(titre, X, 34, { width: LARGEUR, align: 'right' });
  const refs = [
    ['N°', f.numero_facture],
    ['Date', dateFr(f.date_emission)],
    estNote ? ['Corrige', origine?.numero_facture || '—'] : ['Échéance', dateFr(f.date_echeance)],
  ];
  if (!estNote && devis?.numero_devis) refs.push(['Devis', devis.numero_devis]);
  let yr = 70;
  refs.forEach(([k, v]) => {
    doc.font('Helvetica').fontSize(9).fillColor(C.texte2).text(k, droite - 190, yr, { width: 70, align: 'right' });
    doc.font('Helvetica-Bold').fillColor(C.marine).text(v, droite - 110, yr, { width: 110, align: 'right' });
    yr += 14;
  });

  // ---------------------------------------------------------------- client
  let y = Math.max(yr, 118) + 18;
  doc.moveTo(X, y).lineTo(droite, y).lineWidth(1).strokeColor(C.bord).stroke();
  y += 16;
  const largeurClient = 250;
  const xClient = droite - largeurClient;
  const lignesClient = [
    [client.nom, client.prenom].filter(Boolean).join(' '),
    client.adresse,
    `${client.code_postal || ''} ${client.ville || ''}`.trim(),
    client.pays && client.pays !== 'Belgique' ? client.pays : null,
    client.numero_tva ? `TVA ${client.numero_tva}` : (client.numero_entreprise ? `N° entreprise ${nEntreprise(client.numero_entreprise)}` : null),
  ].filter(Boolean);
  const hClient = 28 + lignesClient.length * 13;
  doc.roundedRect(xClient, y, largeurClient, hClient, 8).fill(C.fond);
  doc.font('Helvetica-Bold').fontSize(7.5).fillColor(C.texte2).text(estNote ? 'CLIENT' : 'FACTURÉ À', xClient + 14, y + 10, { characterSpacing: 1 });
  let yc = y + 23;
  lignesClient.forEach((t, i) => {
    doc.font(i === 0 ? 'Helvetica-Bold' : 'Helvetica').fontSize(i === 0 ? 10.5 : 9.5).fillColor(C.marine).text(t, xClient + 14, yc, { width: largeurClient - 28 });
    yc += 13;
  });
  // À gauche : objet du document
  doc.font('Helvetica-Bold').fontSize(7.5).fillColor(C.texte2).text('OBJET', X, y + 10, { characterSpacing: 1 });
  const objet = estNote
    ? `Correction de la facture ${origine?.numero_facture || ''}${origine?.date_emission ? ` du ${dateFr(origine.date_emission)}` : ''}`
    : (f.type_facture && f.type_facture !== 'solde' && f.pourcentage
      ? `Facture ${f.type_facture === 'acompte' ? "d'acompte" : "d'avancement"} (${nombre(f.pourcentage)} %)${devis?.numero_devis ? ` sur le devis ${devis.numero_devis}` : ''}`
      : (devis?.numero_devis ? `Installation selon le devis ${devis.numero_devis}` : 'Fourniture et installation'));
  doc.font('Helvetica').fontSize(10).fillColor(C.marine).text(objet, X, y + 23, { width: xClient - X - 20 });
  if (estNote && f.motif) {
    doc.font('Helvetica-Oblique').fontSize(9).fillColor(C.texte2).text(`Motif : ${f.motif}`, X, doc.y + 4, { width: xClient - X - 20 });
  }
  y = Math.max(y + hClient, doc.y) + 22;

  // ---------------------------------------------------------------- lignes
  const col = { desc: X + 10, qte: X + 262, pu: X + 300, tva: X + 382, tot: X + 420 };
  const largeurs = { desc: 245, qte: 34, pu: 76, tva: 34, tot: LARGEUR - 430 };
  const entete = () => {
    doc.rect(X, y, LARGEUR, 24).fill(C.marine);
    doc.font('Helvetica-Bold').fontSize(8).fillColor('#FFFFFF');
    doc.text('DESCRIPTION', col.desc, y + 8, { width: largeurs.desc, characterSpacing: 0.6 });
    doc.text('QTÉ', col.qte, y + 8, { width: largeurs.qte, align: 'right', characterSpacing: 0.6 });
    doc.text('PRIX UNIT. HT', col.pu, y + 8, { width: largeurs.pu, align: 'right', characterSpacing: 0.6 });
    doc.text('TVA', col.tva, y + 8, { width: largeurs.tva, align: 'right', characterSpacing: 0.6 });
    doc.text('TOTAL HT', col.tot, y + 8, { width: largeurs.tot, align: 'right', characterSpacing: 0.6 });
    y += 24;
  };
  entete();
  const bases = {};
  let sousTotal = 0;
  (lignes.length ? lignes : [{ description: 'Selon devis', quantite: 1, prix_unitaire: f.montant_ht, total: f.montant_ht, taux: null }])
    .forEach((l) => {
      const desc = l.description || 'Article';
      doc.font('Helvetica').fontSize(9.5);
      const h = Math.max(26, doc.heightOfString(desc, { width: largeurs.desc }) + 14);
      if (y + h > 700) { doc.addPage(); doc.rect(0, 0, 595.28, 6).fill(C.soleil); y = 40; entete(); }
      const total = parseFloat(l.total ?? (l.quantite * l.prix_unitaire)) || 0;
      sousTotal += total;
      if (l.taux !== null && l.taux !== undefined) bases[parseFloat(l.taux)] = (bases[parseFloat(l.taux)] || 0) + total;
      doc.fillColor(C.marine).text(desc, col.desc, y + 8, { width: largeurs.desc });
      doc.text(nombre(l.quantite), col.qte, y + 8, { width: largeurs.qte, align: 'right' });
      doc.text(euro(l.prix_unitaire), col.pu, y + 8, { width: largeurs.pu, align: 'right' });
      doc.text(l.taux !== null && l.taux !== undefined ? pct(l.taux) : '', col.tva, y + 8, { width: largeurs.tva, align: 'right' });
      doc.font('Helvetica-Bold').text(euro(total), col.tot, y + 8, { width: largeurs.tot, align: 'right' });
      y += h;
      doc.moveTo(X, y).lineTo(droite, y).lineWidth(0.7).strokeColor(C.bord).stroke();
    });

  // ---------------------------------------------------------------- totaux
  y += 14;
  if (y > 610) { doc.addPage(); doc.rect(0, 0, 595.28, 6).fill(C.soleil); y = 40; }
  const yDebutTotaux = y;
  const xt = droite - 230;
  const ligneTotal = (lib, val, opts = {}) => {
    doc.font(opts.gras ? 'Helvetica-Bold' : 'Helvetica').fontSize(opts.taille || 9.5).fillColor(opts.couleur || C.texte2)
      .text(lib, xt, y, { width: 140 });
    doc.font('Helvetica-Bold').fillColor(opts.couleurValeur || C.marine).text(val, xt + 130, y, { width: 100, align: 'right' });
    y += opts.pas || 17;
  };
  const remise = parseFloat(f.remise || devis?.remise || 0);
  if (remise > 0 && sousTotal > 0) {
    ligneTotal('Sous-total HT', euro(sousTotal));
    ligneTotal(`Remise ${nombre(remise)} %`, `-${euro(sousTotal - parseFloat(f.montant_ht || 0))}`, { couleurValeur: '#B86A00' });
  }
  ligneTotal('Total HT', euro(f.montant_ht));
  const tauxListe = Object.keys(bases).map(Number).sort((a, b) => b - a);
  if (tauxListe.length > 1) {
    tauxListe.forEach((t, i) => {
      const base = Math.round(bases[t] * (1 - remise / 100) * 100) / 100;
      // solde après acompte : l'écart d'arrondi (ajustement_tva) va au taux le plus élevé, comme en base
      const ajust = i === 0 ? Math.round(parseFloat(f.ajustement_tva || 0) * 100) : 0;
      ligneTotal(`TVA ${pct(t)} sur ${euro(base)}`, euro((Math.round(base * t) + ajust) / 100));
    });
  } else {
    ligneTotal(tauxListe.length ? `TVA ${pct(tauxListe[0])}` : 'TVA', euro(f.montant_tva));
  }
  y += 4;
  doc.roundedRect(xt - 10, y - 2, 240, 32, 6).fill(C.marine);
  doc.rect(xt - 10, y - 2, 4, 32).fill(C.soleil);
  doc.font('Helvetica-Bold').fontSize(11).fillColor('#FFFFFF').text(estNote ? 'Montant crédité TVAC' : 'Total TVAC', xt + 2, y + 9, { width: 140 });
  doc.fontSize(13).text(euro(signe * parseFloat(f.montant_ttc || 0)), xt + 90, y + 8, { width: 128, align: 'right' });

  // ---------------------------------------------------------------- paiement (à gauche des totaux)
  const yp = yDebutTotaux;
  const largeurPaiement = xt - X - 30;
  if (!estNote && !brouillon) {
    const restant = parseFloat(f.montant_restant ?? f.montant_ttc);
    const paye = restant <= 0.001;
    const nbLignes = paye ? 0 : (soc.bic ? 5 : 4);
    const hBoite = paye ? 64 : 34 + nbLignes * 14;
    doc.roundedRect(X, yp, largeurPaiement, hBoite, 8).lineWidth(1).fillAndStroke(paye ? '#E6F4EC' : C.creme, paye ? '#BFE3CE' : '#F3E3B8');
    doc.font('Helvetica-Bold').fontSize(7.5).fillColor(C.texte2).text(paye ? 'FACTURE RÉGLÉE' : 'PAIEMENT', X + 12, yp + 10, { characterSpacing: 1 });
    if (paye) {
      doc.font('Helvetica-Bold').fontSize(11).fillColor('#1E8E5A').text('Payée — merci !', X + 12, yp + 26);
      doc.font('Helvetica').fontSize(9).fillColor(C.marine).text(`Montant reçu : ${euro(f.montant_paye || f.montant_ttc)}`, X + 12, yp + 44);
    } else {
      const lp = [
        ['À payer', euro(restant)],
        ['Avant le', dateFr(f.date_echeance)],
        ['IBAN', ibanLisible(soc.iban) || 'non renseigné'],
        ['Communication', communicationStructuree(f.numero_facture)],
      ];
      if (soc.bic) lp.splice(3, 0, ['BIC', soc.bic]);
      let yl = yp + 25;
      lp.forEach(([k, v]) => {
        doc.font('Helvetica').fontSize(8.5).fillColor(C.texte2).text(k, X + 12, yl, { width: 72 });
        doc.font('Helvetica-Bold').fillColor(C.marine).text(v, X + 84, yl, { width: largeurPaiement - 96 });
        yl += 14;
      });
    }
  } else if (estNote) {
    doc.roundedRect(X, yp, largeurPaiement, 60, 8).lineWidth(1).fillAndStroke(C.fond, C.bord);
    doc.font('Helvetica-Bold').fontSize(7.5).fillColor(C.texte2).text('À SAVOIR', X + 12, yp + 10, { characterSpacing: 1 });
    doc.font('Helvetica').fontSize(9).fillColor(C.marine).text(
      `Ce montant est déduit de la facture ${origine?.numero_facture || ''}. S'il a déjà été payé, il vous est remboursé.`,
      X + 12, yp + 25, { width: largeurPaiement - 24 });
  }

  // ---------------------------------------------------------------- pied de page (mentions)
  const yPied = 790;
  doc.moveTo(X, yPied - 10).lineTo(droite, yPied - 10).lineWidth(0.7).strokeColor(C.bord).stroke();
  const mentions = [
    soc.nom || 'Anneessens & Co',
    adresseSoc,
    soc.numero_entreprise ? `BCE ${nEntreprise(soc.numero_entreprise)}` : null,
    soc.numero_tva ? `TVA ${soc.numero_tva}` : null,
    soc.iban ? `IBAN ${ibanLisible(soc.iban)}` : null,
  ].filter(Boolean).join('  ·  ');
  doc.font('Helvetica').fontSize(7.5).fillColor(C.texte2).text(mentions, X, yPied - 2, { width: LARGEUR, align: 'center', lineBreak: false });
  if (!estNote) {
    doc.text(`Paiement à ${soc.delai_paiement_j || 30} jours. Tout retard de paiement peut entraîner des intérêts de retard conformément à la loi du 2 août 2002.`,
      X, yPied + 9, { width: LARGEUR, align: 'center', lineBreak: false });
  }
}

/** PDF en mémoire (Buffer) d'une facture ou d'une note de crédit ; null si elle n'existe pas. */
async function pdfFacture(idFacture) {
  const donnees = await lireDonnees(idFacture);
  if (!donnees) return null;
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margins: { top: MARGE, left: MARGE, right: MARGE, bottom: 10 }, info: {
      Title: `${donnees.f.type_document === 'note_credit' ? 'Note de crédit' : 'Facture'} ${donnees.f.numero_facture}`,
      Author: donnees.soc.nom || 'Anneessens & Co',
    } });
    const morceaux = [];
    doc.on('data', (m) => morceaux.push(m));
    doc.on('end', () => resolve(Buffer.concat(morceaux)));
    doc.on('error', reject);
    try { dessiner(doc, donnees); doc.end(); } catch (e) { reject(e); }
  });
}

module.exports = { pdfFacture, communicationStructuree, euro };
