/**
 * Service de l'état préparatoire de TVA (partie 3 de l'étape 3).
 * Lit les données de la période (vues SQL du script 10_tva_etat.sql)
 * et délègue tous les calculs à utils/tva.js.
 */
const { QueryTypes } = require('sequelize');
const { sequelize } = require('../config/database');
const tva = require('../utils/tva');

const lire = (sql, replacements) => sequelize.query(sql, { replacements, type: QueryTypes.SELECT });

/** Périodicité enregistrée dans les paramètres de l'entreprise (table societe). */
async function lirePeriodicite() {
  const [societe] = await lire('SELECT id_societe, periodicite_tva FROM societe ORDER BY id_societe LIMIT 1');
  return societe ? (societe.periodicite_tva || 'trimestrielle') : 'trimestrielle';
}

async function modifierPeriodicite(periodicite) {
  if (!tva.PERIODICITES.includes(periodicite)) {
    const e = new Error('Périodicité invalide (trimestrielle ou mensuelle)');
    e.statusCode = 400;
    throw e;
  }
  const [, meta] = await sequelize.query(
    'UPDATE societe SET periodicite_tva = :p WHERE id_societe = (SELECT MIN(id_societe) FROM societe)',
    { replacements: { p: periodicite } });
  if (!meta || meta.rowCount === 0) {
    const e = new Error('Aucune fiche entreprise (societe) : impossible d\'enregistrer le paramètre');
    e.statusCode = 404;
    throw e;
  }
  return periodicite;
}

/**
 * Calcule l'état de TVA et le contrôle de concordance pour une période.
 * @param {{annee, numero, periodicite?}} demande — si periodicite est absente, on prend le paramètre de l'entreprise
 */
async function calculerEtat({ annee, numero, periodicite }) {
  const parametre = await lirePeriodicite();
  const periode = tva.bornesPeriode({ annee, numero, periodicite: periodicite || parametre });
  const r = { debut: periode.debut, fin: periode.fin };

  const [lignesVente, lignesAchat, ecritures, totaux] = await Promise.all([
    lire(`SELECT * FROM v_tva_ventes_base WHERE date_document BETWEEN :debut AND :fin`, r),
    lire(`SELECT * FROM v_tva_achats_base WHERE date_document BETWEEN :debut AND :fin`, r),
    lire(`SELECT id_facture, id_facture_achat, SUM(tva_451) AS tva_451, SUM(tva_411) AS tva_411
          FROM v_tva_ecritures GROUP BY id_facture, id_facture_achat`, r),
    lire(`SELECT COALESCE(SUM(tva_451), 0) AS total451, COALESCE(SUM(tva_411), 0) AS total411
          FROM v_tva_ecritures WHERE date_ecriture BETWEEN :debut AND :fin`, r),
  ]);

  const facturesVente = tva.calculerFacturesVente(lignesVente);
  const facturesAchat = tva.calculerFacturesAchat(lignesAchat);
  const etat = tva.construireEtat(facturesVente, facturesAchat);

  const unique = (arr, cle) => [...new Map(arr.map((x) => [x[cle], x])).values()];
  const concordance = tva.controlerConcordance({
    facturesVente,
    facturesAchat,
    stockeesVente: unique(lignesVente, 'id_facture').map((l) => ({ id_facture: l.id_facture, montant_tva: l.montant_tva })),
    stockeesAchat: unique(lignesAchat, 'id_facture_achat').map((l) => ({ id_facture_achat: l.id_facture_achat,
      tva_deductible: (l.type_document === 'note_credit' ? -1 : 1) * Number(l.tva_deductible) })),
    ecrituresVente: ecritures.filter((e) => e.id_facture !== null).map((e) => ({ id_facture: e.id_facture, tva: e.tva_451 })),
    ecrituresAchat: ecritures.filter((e) => e.id_facture_achat !== null).map((e) => ({ id_facture_achat: e.id_facture_achat, tva: e.tva_411 })),
    total451: totaux[0].total451,
    total411: totaux[0].total411,
  });

  delete etat._cents;
  return {
    periode: { ...periode, parametre_entreprise: parametre },
    documents: {
      factures_vente: facturesVente.size,
      factures_achat: facturesAchat.size,
    },
    etat,
    concordance,
  };
}

module.exports = { calculerEtat, lirePeriodicite, modifierPeriodicite };
