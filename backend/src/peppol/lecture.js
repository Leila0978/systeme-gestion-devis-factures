'use strict';
/**
 * Lecture unique d'une facture (TC-12) : l'écran, le PDF et le XML doivent partir de
 * cette réponse. Aucun d'eux ne recalcule les montants.
 *
 * Adapté au schéma du projet (database/schema.sql) :
 *  - le n° d'entreprise du client est tiré de client.numero_tva (« BE0876543270 » → 0876543270) ;
 *  - les lignes viennent de ligne_facture ; si la facture n'en a pas encore (la conversion
 *    devis → facture ne les copie pas aujourd'hui), on reprend celles du devis et on le signale ;
 *  - les colonnes de la partie 2 (ligne_facture.intitule, ligne_facture.id_taux → taux_tva)
 *    sont utilisées si elles existent, sans être obligatoires.
 */
const { ventiler, enCentimes } = require('./montants');
const { normaliserBce } = require('./identifiants');

const PAYS = {
  belgique: 'BE', france: 'FR', luxembourg: 'LU', 'pays-bas': 'NL', allemagne: 'DE',
  be: 'BE', fr: 'FR', lu: 'LU', nl: 'NL', de: 'DE',
};
function codePays(pays) {
  const p = String(pays || '').trim().toLowerCase();
  if (!p) return 'BE';
  if (PAYS[p]) return PAYS[p];
  return /^[a-z]{2}$/.test(p) ? p.toUpperCase() : 'BE';
}

/** Unité libre du catalogue → code UN/ECE Rec 20 attendu par PEPPOL. */
function codeUnite(unite) {
  const u = String(unite || '').trim().toLowerCase();
  if (['m²', 'm2'].includes(u)) return 'MTK';
  if (['m', 'mètre', 'metre'].includes(u)) return 'MTR';
  if (['h', 'heure', 'heures'].includes(u)) return 'HUR';
  if (['kg'].includes(u)) return 'KGM';
  return 'C62'; // unité, intervention, projet…
}

let colonnes = null;
async function colonnesOptionnelles(db) {
  if (colonnes) return colonnes;
  const { rows } = await db.query(
    `SELECT table_name, column_name FROM information_schema.columns
      WHERE table_schema = current_schema()
        AND ((table_name = 'ligne_facture' AND column_name IN ('intitule', 'id_taux'))
          OR (table_name = 'taux_tva' AND column_name = 'taux')
          OR (table_name = 'facture' AND column_name = 'ajustement_tva'))`);
  const a = (t, c) => rows.some((r) => r.table_name === t && r.column_name === c);
  colonnes = { intitule: a('ligne_facture', 'intitule'), idTaux: a('ligne_facture', 'id_taux') && a('taux_tva', 'taux'),
    ajustement: a('facture', 'ajustement_tva') };
  return colonnes;
}

/** Vendeur = première fiche de la table societe (comme services/tva.service.js). */
async function lireVendeur(db) {
  const { rows } = await db.query('SELECT * FROM societe ORDER BY id_societe LIMIT 1');
  if (!rows[0]) return null;
  const s = rows[0];
  return { ...s, raison_sociale: s.nom, pays: codePays(s.pays) };
}

async function lireLignesFacture(db, idFacture) {
  const c = await colonnesOptionnelles(db);
  const designation = c.intitule
    ? "COALESCE(NULLIF(TRIM(lf.intitule), ''), NULLIF(TRIM(lf.description_personnalisee), ''), p.nom)"
    : "COALESCE(NULLIF(TRIM(lf.description_personnalisee), ''), p.nom)";
  const taux = c.idTaux ? 'COALESCE(t.taux, lf.tva)' : 'lf.tva';
  const { rows } = await db.query(
    `SELECT lf.ordre, ${designation} AS designation, lf.quantite, p.unite AS unite_libre,
            lf.prix_unitaire, ROUND(lf.quantite * lf.prix_unitaire, 2) AS montant_ht, ${taux} AS tva
       FROM ligne_facture lf
       LEFT JOIN prestation_service p ON p.id_prestation = lf.id_prestation
       ${c.idTaux ? 'LEFT JOIN taux_tva t ON t.id_taux = lf.id_taux' : ''}
      WHERE lf.id_facture = $1
      ORDER BY lf.ordre, lf.id_ligne_facture`, [idFacture]);
  return rows;
}

async function lireLignesDevis(db, idDevis) {
  const { rows } = await db.query(
    `SELECT ld.ordre, COALESCE(NULLIF(TRIM(ld.description_personnalisee), ''), p.nom) AS designation,
            ld.quantite, p.unite AS unite_libre, ld.prix_unitaire,
            ROUND(ld.quantite * ld.prix_unitaire, 2) AS montant_ht, ld.tva
       FROM ligne_devis ld
       LEFT JOIN prestation_service p ON p.id_prestation = ld.id_prestation
      WHERE ld.id_devis = $1
      ORDER BY ld.ordre, ld.id_ligne_devis`, [idDevis]);
  return rows;
}

/**
 * @param {{query: Function}} db  pool `pg`
 * @param {number} idFacture
 */
async function lireFacture(db, idFacture) {
  const c = await colonnesOptionnelles(db);
  const { rows: fr } = await db.query(
    `SELECT f.id_facture, f.numero_facture, f.date_emission, f.date_echeance,
            ${c.ajustement ? 'f.ajustement_tva' : '0 AS ajustement_tva'},
            f.montant_ht, f.montant_tva, f.montant_ttc, f.remise, f.statut_paiement, f.id_devis,
            c.id_client, c.id_utilisateur AS client_utilisateur, c.nom, c.prenom,
            c.type_client, c.numero_tva, c.adresse, c.code_postal, c.ville, c.pays, c.email
       FROM facture f
       JOIN client c ON c.id_client = f.id_client
      WHERE f.id_facture = $1`,
    [idFacture],
  );
  if (!fr.length) return null;
  const f = fr[0];

  let lignes = await lireLignesFacture(db, idFacture);
  let sourceLignes = 'facture';
  if (!lignes.length && f.id_devis) {
    lignes = await lireLignesDevis(db, f.id_devis);
    sourceLignes = lignes.length ? 'devis' : 'aucune';
  } else if (!lignes.length) {
    sourceLignes = 'aucune';
  }
  lignes = lignes.map((l, i) => ({ ...l, ordre: l.ordre ?? i + 1, unite: codeUnite(l.unite_libre) }));

  const nom = [f.nom, f.type_client === 'particulier' ? f.prenom : null].filter(Boolean).join(' ').trim();
  return {
    facture: {
      id: f.id_facture,
      numero: f.numero_facture,
      dateEmission: f.date_emission,
      dateEcheance: f.date_echeance,
      montantHt: f.montant_ht,
      montantTva: f.montant_tva,
      montantTtc: f.montant_ttc,
      remise: f.remise,
      statut: f.statut_paiement,
    },
    client: {
      id: f.id_client,
      idUtilisateur: f.client_utilisateur,
      nom: nom || f.nom,
      type: f.type_client,
      numeroTva: f.numero_tva,
      numeroEntreprise: f.numero_tva ? normaliserBce(f.numero_tva) : null,
      adresse: f.adresse,
      codePostal: f.code_postal,
      ville: f.ville,
      pays: codePays(f.pays),
      email: f.email,
    },
    lignes,
    sourceLignes,
    ventilation: ventiler(lignes, enCentimes(f.ajustement_tva || 0)),
  };
}

/** XML figé à l'émission (table archive_facture), ou null : prioritaire sur un XML reconstruit. */
async function lireXmlArchive(db, idFacture) {
  const { rows: t } = await db.query("SELECT to_regclass('archive_facture') AS t");
  if (!t[0].t) return null;
  const { rows } = await db.query(
    "SELECT xml, encode(sha256(convert_to(xml, 'UTF8')), 'hex') = xml_sha256 AS ok FROM archive_facture WHERE id_facture = $1", [idFacture]);
  if (!rows.length || rows[0].xml === null) return null;
  if (!rows[0].ok) {
    const e = new Error("L'archive XML de cette facture a été altérée : empreinte différente.");
    e.archiveAlteree = true;
    throw e;
  }
  return rows[0].xml;
}

module.exports = { lireXmlArchive, lireFacture, lireVendeur, codePays, codeUnite };
