/**
 * Point 2 (demande du prof) : archivage des factures et des notes de crédit.
 *
 * À l'émission, on garde le PDF et le XML UBL EXACTS dans la table archive_facture,
 * avec leur empreinte SHA-256 (database/migrations/archivage_factures.sql).
 *  - Le téléchargement renvoie toujours le PDF archivé : il n'est plus recréé à chaque clic,
 *    donc changer le nom du client ne change plus une facture déjà émise.
 *  - verifierArchive() recalcule les empreintes pour détecter une modification.
 *  - Un trigger de la base interdit de modifier ou de supprimer une archive.
 *
 * L'archive est faite juste après la transaction d'émission. Une facture émise avant
 * cette version (ou si l'archivage a échoué) est archivée à son premier téléchargement.
 */
const crypto = require('crypto');
const { QueryTypes } = require('sequelize');
const { sequelize } = require('../config/database');
const { pdfFacture } = require('./pdfFacture');
const pool = require('../peppol/db');
const { lireFacture, lireVendeur } = require('../peppol/lecture');
const { genererUbl } = require('../peppol/ubl');

const sha256 = (contenu) => crypto.createHash('sha256').update(contenu).digest('hex');

// XML UBL : seulement pour un client professionnel (un particulier ne passe pas par PEPPOL)
async function xmlPourArchive(idFacture) {
  try {
    const doc = await lireFacture(pool, idFacture);
    if (!doc || !doc.client || doc.client.type !== 'professionnel') return null;
    const vendeur = await lireVendeur(pool);
    return genererUbl(doc, vendeur);
  } catch (e) {
    // Vendeur incomplet, numéro invalide… : le PDF est quand même archivé
    console.error(`Archivage : XML non généré pour la facture ${idFacture} :`, e.message);
    return null;
  }
}

async function lireArchive(idFacture) {
  const [a] = await sequelize.query('SELECT * FROM archive_facture WHERE id_facture = :id',
    { replacements: { id: idFacture }, type: QueryTypes.SELECT });
  return a || null;
}

/**
 * Archive une facture ou une note de crédit ÉMISE (une seule fois).
 * Retourne l'archive (existante ou nouvelle), ou null pour un brouillon / une facture inconnue.
 */
async function archiverFacture(idFacture, idUtilisateur = null) {
  const deja = await lireArchive(idFacture);
  if (deja) return deja;
  const [f] = await sequelize.query('SELECT statut_document FROM facture WHERE id_facture = :id',
    { replacements: { id: idFacture }, type: QueryTypes.SELECT });
  if (!f || f.statut_document !== 'emise') return null;   // un brouillon ne s'archive pas
  const pdf = await pdfFacture(idFacture);
  const xml = await xmlPourArchive(idFacture);
  await sequelize.query(
    `INSERT INTO archive_facture (id_facture, pdf, pdf_sha256, xml, xml_sha256, archive_par)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (id_facture) DO NOTHING`,   // deux téléchargements simultanés : une seule archive
    { bind: [idFacture, pdf, sha256(pdf), xml, xml === null ? null : sha256(xml), idUtilisateur] });
  return lireArchive(idFacture);
}

/** Recalcule les empreintes : l'archive a-t-elle été modifiée depuis l'émission ? */
async function verifierArchive(idFacture) {
  const a = await lireArchive(idFacture);
  if (!a) return { archivee: false };
  const pdfIntact = sha256(a.pdf) === a.pdf_sha256;
  const xmlIntact = a.xml === null ? null : sha256(a.xml) === a.xml_sha256;
  return {
    archivee: true,
    archive_le: a.archive_le,
    pdf_sha256: a.pdf_sha256,
    xml_sha256: a.xml_sha256,
    pdf_intact: pdfIntact,
    xml_intact: xmlIntact,          // null : pas de XML (client particulier)
    intacte: pdfIntact && xmlIntact !== false
  };
}

module.exports = { archiverFacture, lireArchive, verifierArchive, sha256 };
