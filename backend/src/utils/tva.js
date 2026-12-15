/**
 * Calculs de TVA — partie 3 de l'étape 3 (état préparatoire de TVA).
 *
 * Toutes les fonctions sont « pures » : elles ne lisent pas la base de données,
 * ce qui permet de les tester seules (tests unitaires).
 *
 * Règle d'or : on calcule en CENTIMES ENTIERS, jamais en nombres à virgule
 * (0,1 + 0,2 ne fait pas exactement 0,3 en JavaScript).
 *
 * Règle d'arrondi (retour du professeur du 3/12) :
 *   la TVA est calculée TAUX PAR TAUX (base du taux × taux), arrondie au centime,
 *   puis les montants de chaque taux sont additionnés.
 *   On ne recalcule jamais une TVA à partir d'un taux moyen.
 */

const PERIODICITES = ['trimestrielle', 'mensuelle'];

// ---------- conversions ----------

/** "2500.00", 2500, "-105.5" -> centimes entiers (250000, -10550). */
function toCents(valeur) {
  if (valeur === null || valeur === undefined || valeur === '') return 0;
  const s = String(valeur).trim();
  if (!/^-?\d+(\.\d+)?$/.test(s)) throw new Error(`Montant invalide : ${valeur}`);
  const negatif = s.startsWith('-');
  const [ent, dec = ''] = s.replace('-', '').split('.');
  const dec3 = (dec + '000').slice(0, 3); // on garde 3 décimales pour arrondir correctement
  let cents = parseInt(ent, 10) * 100 + parseInt(dec3.slice(0, 2), 10);
  if (parseInt(dec3[2], 10) >= 5) cents += 1;
  return negatif ? -cents : cents;
}

/** centimes -> nombre à 2 décimales (pour le JSON). */
function fromCents(cents) {
  return Math.round(cents) / 100;
}

/** Taux "21.00" ou 21 -> points de base entiers (2100). 6 % -> 600. */
function tauxEnPointsDeBase(taux) {
  return toCents(taux); // même logique : 2 décimales
}

/** Division entière arrondie au plus proche, demi-unité éloignée de zéro. */
function divArrondi(numerateur, denominateur) {
  const signe = Math.sign(numerateur) * Math.sign(denominateur) || 1;
  const n = Math.abs(numerateur);
  const d = Math.abs(denominateur);
  return signe * Math.floor((2 * n + d) / (2 * d));
}

/** TVA (en centimes) d'une base (en centimes) à un taux donné, arrondie au centime. */
function tvaSurBase(baseCents, taux) {
  return divArrondi(baseCents * tauxEnPointsDeBase(taux), 10000);
}

// ---------- périodes ----------

const pad = (n) => String(n).padStart(2, '0');
const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

/**
 * Bornes d'une période de TVA.
 * @param {{annee:number, periodicite:'trimestrielle'|'mensuelle', numero:number}} p
 * numero = n° du trimestre (1-4) ou du mois (1-12).
 * @returns {{debut:string, fin:string, libelle:string, periodicite:string}}
 */
function bornesPeriode({ annee, periodicite, numero }) {
  annee = Number(annee);
  numero = Number(numero);
  if (!Number.isInteger(annee) || annee < 2000 || annee > 2100) throw erreur400('Année invalide');
  if (!PERIODICITES.includes(periodicite)) throw erreur400('Périodicité invalide (trimestrielle ou mensuelle)');
  let moisDebut, moisFin, libelle;
  if (periodicite === 'trimestrielle') {
    if (!Number.isInteger(numero) || numero < 1 || numero > 4) throw erreur400('Trimestre invalide (1 à 4)');
    moisDebut = (numero - 1) * 3 + 1;
    moisFin = moisDebut + 2;
    libelle = `T${numero} ${annee}`;
  } else {
    if (!Number.isInteger(numero) || numero < 1 || numero > 12) throw erreur400('Mois invalide (1 à 12)');
    moisDebut = moisFin = numero;
    libelle = `${MOIS[numero - 1]} ${annee}`;
  }
  const dernierJour = new Date(Date.UTC(annee, moisFin, 0)).getUTCDate();
  return {
    periodicite,
    debut: `${annee}-${pad(moisDebut)}-01`,
    fin: `${annee}-${pad(moisFin)}-${pad(dernierJour)}`,
    libelle,
  };
}

function erreur400(message) {
  const e = new Error(message);
  e.statusCode = 400;
  return e;
}

// ---------- ventes (TVA due) ----------

/**
 * TVA de chaque facture de vente, taux par taux.
 * @param {Array} lignes une ligne par (facture, taux) :
 *   { id_facture, numero_facture, type_document, taux, base, remise, base_totale_facture }
 *   - base : somme HT des lignes de la facture à ce taux (montant positif)
 *   - remise : remise globale de la facture (HT), répartie au prorata des bases
 *   - type_document : 'facture' (+) ou 'note_credit' (−)
 * @returns {Map<id_facture, {numero, signe, parTaux: Map<taux,{base,tva}>, tva}>} montants en centimes
 */
function calculerFacturesVente(lignes) {
  const factures = new Map();
  for (const l of lignes) {
    if (!factures.has(l.id_facture)) {
      factures.set(l.id_facture, {
        id_facture: l.id_facture,
        numero: l.numero_facture,
        type_document: l.type_document,
        signe: l.type_document === 'note_credit' ? -1 : 1,
        remise: toCents(l.remise),
        ajustement: toCents(l.ajustement_tva || 0), // solde après acompte : écart d'arrondi (migrations/solde_tva_ajustement.sql)
        bases: [],
      });
    }
    factures.get(l.id_facture).bases.push({ taux: Number(l.taux), base: toCents(l.base) });
  }
  for (const f of factures.values()) {
    // Répartition de la remise globale au prorata des bases (le dernier taux reçoit l'arrondi restant).
    const total = f.bases.reduce((s, b) => s + b.base, 0);
    let resteRemise = Math.min(f.remise, total);
    f.bases.sort((a, b) => b.taux - a.taux);
    f.bases.forEach((b, i) => {
      const part = i === f.bases.length - 1 ? resteRemise : (total ? divArrondi(f.remise * b.base, total) : 0);
      b.base -= part;
      resteRemise -= part;
    });
    f.parTaux = new Map();
    f.tva = 0;
    f.bases.forEach((b, i) => {
      const base = f.signe * b.base;
      // arrondi taux par taux, facture par facture ; l'ajustement du solde va au taux le plus élevé
      const tva = tvaSurBase(base, b.taux) + (i === 0 ? f.signe * f.ajustement : 0);
      f.parTaux.set(b.taux, { base, tva });
      f.tva += tva;
    });
    delete f.bases;
    delete f.ajustement;
  }
  return factures;
}

// ---------- achats (TVA déductible) ----------

/**
 * @param {Array} lignes { id_facture_achat, numero_fournisseur, fournisseur, taux, base, pourcentage_deductible }
 * @returns {Map<id_facture_achat, {numero, parTaux: Map<taux,{base,tva,tva_deductible}>, tva, tva_deductible}>}
 */
function calculerFacturesAchat(lignes) {
  const factures = new Map();
  for (const l of lignes) {
    if (!factures.has(l.id_facture_achat)) {
      factures.set(l.id_facture_achat, {
        id_facture_achat: l.id_facture_achat,
        numero: l.numero_fournisseur,
        fournisseur: l.fournisseur,
        type_document: l.type_document || 'facture',
        parTaux: new Map(),
        tva: 0,
        tva_deductible: 0,
      });
    }
    const f = factures.get(l.id_facture_achat);
    // une note de crédit d'achat (migrations/ecritures_acompte_achat.sql) diminue la TVA déductible
    const base = (l.type_document === 'note_credit' ? -1 : 1) * toCents(l.base);
    const tva = tvaSurBase(base, l.taux);
    const pct = l.pourcentage_deductible === null || l.pourcentage_deductible === undefined ? 10000 : toCents(l.pourcentage_deductible);
    const deductible = divArrondi(tva * pct, 10000);
    const taux = Number(l.taux);
    const cumul = f.parTaux.get(taux) || { base: 0, tva: 0, tva_deductible: 0 };
    cumul.base += base;
    cumul.tva += tva;
    cumul.tva_deductible += deductible;
    f.parTaux.set(taux, cumul);
    f.tva += tva;
    f.tva_deductible += deductible;
  }
  return factures;
}

// ---------- état de TVA ----------

function totaliserParTaux(factures, champs) {
  const parTaux = new Map();
  for (const f of factures.values()) {
    for (const [taux, m] of f.parTaux) {
      const c = parTaux.get(taux) || Object.fromEntries(champs.map((k) => [k, 0]));
      champs.forEach((k) => { c[k] += m[k]; });
      parTaux.set(taux, c);
    }
  }
  return [...parTaux.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([taux, c]) => ({ taux, ...Object.fromEntries(champs.map((k) => [k, fromCents(c[k])])), _c: c }));
}

/**
 * Construit l'état préparatoire de TVA à partir des factures calculées.
 * Solde = TVA due (ventes) − TVA déductible (achats) : positif = à payer, négatif = à récupérer.
 */
function construireEtat(facturesVente, facturesAchat) {
  const ventes = totaliserParTaux(facturesVente, ['base', 'tva']);
  const achats = totaliserParTaux(facturesAchat, ['base', 'tva', 'tva_deductible']);
  const due = ventes.reduce((s, v) => s + v._c.tva, 0);
  const deductible = achats.reduce((s, a) => s + a._c.tva_deductible, 0);
  const solde = due - deductible;
  const propre = (arr) => arr.map(({ _c, ...reste }) => reste);
  return {
    ventes: propre(ventes),
    achats: propre(achats),
    totaux: {
      base_ventes: fromCents(ventes.reduce((s, v) => s + v._c.base, 0)),
      tva_due: fromCents(due),
      base_achats: fromCents(achats.reduce((s, a) => s + a._c.base, 0)),
      tva_deductible: fromCents(deductible),
      solde: fromCents(solde),
      sens: solde > 0 ? 'à payer' : solde < 0 ? 'à récupérer' : 'nul',
    },
    _cents: { due, deductible },
  };
}

// ---------- contrôle de concordance ----------

/**
 * Compare trois sources : la TVA recalculée à partir des lignes, la TVA enregistrée
 * sur chaque facture, et la TVA passée en comptabilité (comptes 451 et 411).
 *
 * @param {object} p
 *   facturesVente / facturesAchat : résultats de calculerFactures*
 *   stockeesVente  : [{id_facture, montant_tva}]           (TVA enregistrée sur la facture)
 *   stockeesAchat  : [{id_facture_achat, tva_deductible}]
 *   ecrituresVente : [{id_facture, tva}]   TVA au compte 451 (crédit − débit) par facture, écritures validées
 *   ecrituresAchat : [{id_facture_achat, tva}] TVA au compte 411 (débit − crédit) par facture d'achat
 *   total451, total411 : totaux de la période, toutes écritures validées confondues
 * @returns {{statut:'concordant'|'ecart', anomalies:Array, totaux:object}}
 */
function controlerConcordance(p) {
  const anomalies = [];
  const ecrV = new Map(p.ecrituresVente.map((e) => [e.id_facture, toCents(e.tva)]));
  const ecrA = new Map(p.ecrituresAchat.map((e) => [e.id_facture_achat, toCents(e.tva)]));
  const stoV = new Map(p.stockeesVente.map((s) => [s.id_facture, toCents(s.montant_tva)]));
  const stoA = new Map(p.stockeesAchat.map((s) => [s.id_facture_achat, toCents(s.tva_deductible)]));

  for (const f of p.facturesVente.values()) {
    const stockee = f.signe * Math.abs(stoV.get(f.id_facture) ?? 0);
    if (stoV.has(f.id_facture) && stockee !== f.tva) {
      anomalies.push({ type: 'facture_tva_differente', document: f.numero,
        message: `TVA enregistrée sur la facture (${fromCents(stockee)} €) ≠ TVA recalculée à partir des lignes (${fromCents(f.tva)} €)`,
        ecart: fromCents(stockee - f.tva) });
    }
    if (!ecrV.has(f.id_facture)) {
      anomalies.push({ type: 'facture_non_comptabilisee', document: f.numero,
        message: `${f.type_document === 'note_credit' ? 'Note de crédit' : 'Facture'} émise sans écriture validée`,
        ecart: fromCents(-f.tva) });
    } else if (ecrV.get(f.id_facture) !== f.tva) {
      anomalies.push({ type: 'ecriture_differente', document: f.numero,
        message: `TVA au compte 451 (${fromCents(ecrV.get(f.id_facture))} €) ≠ TVA de la facture (${fromCents(f.tva)} €)`,
        ecart: fromCents(ecrV.get(f.id_facture) - f.tva) });
    }
  }
  for (const f of p.facturesAchat.values()) {
    if (stoA.has(f.id_facture_achat) && stoA.get(f.id_facture_achat) !== f.tva_deductible) {
      anomalies.push({ type: 'achat_tva_differente', document: f.numero,
        message: `TVA déductible enregistrée (${fromCents(stoA.get(f.id_facture_achat))} €) ≠ TVA déductible recalculée (${fromCents(f.tva_deductible)} €)`,
        ecart: fromCents(stoA.get(f.id_facture_achat) - f.tva_deductible) });
    }
    if (!ecrA.has(f.id_facture_achat)) {
      anomalies.push({ type: 'achat_non_comptabilise', document: f.numero,
        message: 'Facture d\'achat sans écriture validée', ecart: fromCents(-f.tva_deductible) });
    } else if (ecrA.get(f.id_facture_achat) !== f.tva_deductible) {
      anomalies.push({ type: 'ecriture_achat_differente', document: f.numero,
        message: `TVA au compte 411 (${fromCents(ecrA.get(f.id_facture_achat))} €) ≠ TVA déductible (${fromCents(f.tva_deductible)} €)`,
        ecart: fromCents(ecrA.get(f.id_facture_achat) - f.tva_deductible) });
    }
  }

  // Écritures de TVA de la période qui ne correspondent à aucun document de la période
  const dueFactures = [...p.facturesVente.values()].reduce((s, f) => s + f.tva, 0);
  const dedFactures = [...p.facturesAchat.values()].reduce((s, f) => s + f.tva_deductible, 0);
  const t451 = toCents(p.total451);
  const t411 = toCents(p.total411);
  const ecrVenteLiees = [...p.facturesVente.values()].reduce((s, f) => s + (ecrV.get(f.id_facture) || 0), 0);
  const ecrAchatLiees = [...p.facturesAchat.values()].reduce((s, f) => s + (ecrA.get(f.id_facture_achat) || 0), 0);
  if (t451 !== ecrVenteLiees) {
    anomalies.push({ type: 'ecriture_451_sans_facture', document: 'compte 451',
      message: `Écritures au compte 451 sans facture de la période : ${fromCents(t451 - ecrVenteLiees)} €`,
      ecart: fromCents(t451 - ecrVenteLiees) });
  }
  if (t411 !== ecrAchatLiees) {
    anomalies.push({ type: 'ecriture_411_sans_facture', document: 'compte 411',
      message: `Écritures au compte 411 sans facture d'achat de la période : ${fromCents(t411 - ecrAchatLiees)} €`,
      ecart: fromCents(t411 - ecrAchatLiees) });
  }

  return {
    statut: anomalies.length === 0 ? 'concordant' : 'ecart',
    anomalies,
    totaux: {
      tva_due_factures: fromCents(dueFactures),
      tva_due_ecritures_451: fromCents(t451),
      ecart_ventes: fromCents(t451 - dueFactures),
      tva_deductible_factures: fromCents(dedFactures),
      tva_deductible_ecritures_411: fromCents(t411),
      ecart_achats: fromCents(t411 - dedFactures),
    },
  };
}

// ---------- facturation par étapes (règle d'arrondi, correction du livrable 2) ----------

/**
 * Montants d'une facture d'étape (acompte, avancement) : le pourcentage s'applique
 * à la base HT de CHAQUE taux du devis, puis la TVA est calculée taux par taux.
 * Exemple du professeur : 30 % de (180 € à 21 % + 1 995 € à 0 %) -> 663,84 € à payer.
 * @param {Array<{taux:number, base:number|string}>} basesDevis
 * @param {number|string} pourcentage ex. 30
 */
function calculerEtape(basesDevis, pourcentage) {
  const pctPb = toCents(pourcentage);
  if (pctPb <= 0 || pctPb > 10000) throw erreur400('Pourcentage invalide (0 à 100)');
  const lignes = basesDevis.map((b) => {
    const base = divArrondi(toCents(b.base) * pctPb, 10000);
    return { taux: Number(b.taux), base, tva: tvaSurBase(base, b.taux) };
  });
  const ht = lignes.reduce((s, l) => s + l.base, 0);
  const tva = lignes.reduce((s, l) => s + l.tva, 0);
  return {
    lignes: lignes.map((l) => ({ taux: l.taux, base: fromCents(l.base), tva: fromCents(l.tva) })),
    total_ht: fromCents(ht),
    total_tva: fromCents(tva),
    total_ttc: fromCents(ht + tva),
  };
}

// ---------- export CSV ----------

function etatEnCSV(periode, etat, concordance) {
  const n = (x) => String(x.toFixed(2)).replace('.', ',');
  const l = [];
  l.push(`État préparatoire de TVA;${periode.libelle};du ${periode.debut} au ${periode.fin}`);
  l.push('');
  l.push('TVA DUE (ventes);Taux;Base HT;TVA');
  etat.ventes.forEach((v) => l.push(`;${n(v.taux)} %;${n(v.base)};${n(v.tva)}`));
  l.push(`Total;;${n(etat.totaux.base_ventes)};${n(etat.totaux.tva_due)}`);
  l.push('');
  l.push('TVA DÉDUCTIBLE (achats);Taux;Base HT;TVA;TVA déductible');
  etat.achats.forEach((a) => l.push(`;${n(a.taux)} %;${n(a.base)};${n(a.tva)};${n(a.tva_deductible)}`));
  l.push(`Total;;${n(etat.totaux.base_achats)};;${n(etat.totaux.tva_deductible)}`);
  l.push('');
  l.push(`Solde;${etat.totaux.sens};${n(Math.abs(etat.totaux.solde))}`);
  l.push(`Concordance factures / écritures;${concordance.statut === 'concordant' ? 'concordant' : 'ÉCART'}`);
  concordance.anomalies.forEach((a) => l.push(`;${a.document};${a.message.replace(/;/g, ',')}`));
  return '﻿' + l.join('\r\n'); // BOM pour qu'Excel lise les accents
}

module.exports = {
  PERIODICITES,
  toCents,
  fromCents,
  divArrondi,
  tvaSurBase,
  bornesPeriode,
  calculerFacturesVente,
  calculerFacturesAchat,
  construireEtat,
  controlerConcordance,
  calculerEtape,
  etatEnCSV,
};
