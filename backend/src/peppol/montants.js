'use strict';
/**
 * Montants en CENTIMES entiers : aucune erreur d'arrondi en virgule flottante.
 * Règle commune 3 (partie 4) : TVA calculée par taux, sur la somme des bases
 * de ce taux, arrondie au centime ; les montants par taux sont ensuite additionnés.
 */

/** '2500.00' | 2500 | '2500,5' → 250000 (centimes). */
function enCentimes(valeur) {
  if (valeur === null || valeur === undefined || valeur === '') return 0;
  const s = String(valeur).trim().replace(',', '.');
  if (!/^-?\d+(\.\d+)?$/.test(s)) throw new Error(`Montant illisible : ${valeur}`);
  const negatif = s.startsWith('-');
  const [ent, dec = ''] = s.replace('-', '').split('.');
  // arrondi commercial à 2 décimales sur la représentation décimale exacte
  const d3 = (dec + '000').slice(0, 3);
  let c = Number(ent) * 100 + Number(d3.slice(0, 2)) + (Number(d3[2]) >= 5 ? 1 : 0);
  return negatif ? -c : c;
}

/** 250000 → '2500.00' (format XML). */
function versDecimal(centimes) {
  const negatif = centimes < 0;
  const a = Math.abs(centimes);
  return `${negatif ? '-' : ''}${Math.floor(a / 100)}.${String(a % 100).padStart(2, '0')}`;
}

/** Taux '21.00' → '21' ; '6.00' → '6' ; '5.50' → '5.5' (BT-119 / BT-152). */
function normaliserTaux(taux) {
  const n = Number(String(taux).replace(',', '.'));
  if (!Number.isFinite(n) || n < 0 || n > 100) throw new Error(`Taux de TVA invalide : ${taux}`);
  return String(Math.round(n * 100) / 100);
}

/** TVA d'une base (centimes) à un taux, arrondie au centime (demi vers le haut). */
function tvaSurBase(baseCentimes, taux) {
  // taux en centièmes de % pour rester en entiers : 21 % → 2100, 5,5 % → 550
  const t = Math.round(Number(taux) * 100);
  const num = baseCentimes * t; // centimes × centièmes de %
  const q = Math.floor(Math.abs(num) / 10000);
  const r = Math.abs(num) % 10000;
  const res = q + (r >= 5000 ? 1 : 0);
  return num < 0 ? -res : res;
}

/**
 * Ventilation par taux à partir des lignes de facture.
 * @returns {{ parTaux: Array<{taux:string, base:number, tva:number}>, totalHt:number, totalTva:number }}
 */
/**
 * @param {Array} lignes
 * @param {number} [ajustement=0] centimes : écart d'arrondi d'une facture de solde
 *   (TVA du devis − TVA déjà facturée), ajouté à la TVA du taux le plus élevé.
 */
function ventiler(lignes, ajustement = 0) {
  const groupes = new Map();
  for (const l of lignes) {
    const taux = normaliserTaux(l.tva);
    const g = groupes.get(taux) || { taux, base: 0, tva: 0 };
    g.base += enCentimes(l.montant_ht);
    groupes.set(taux, g);
  }
  const parTaux = [...groupes.values()]
    .map((g) => ({ ...g, tva: tvaSurBase(g.base, g.taux) }))
    .sort((a, b) => Number(a.taux) - Number(b.taux));
  if (ajustement && parTaux.length) parTaux[parTaux.length - 1].tva += ajustement;
  const totalHt = parTaux.reduce((s, g) => s + g.base, 0);
  const totalTva = parTaux.reduce((s, g) => s + g.tva, 0);
  return { parTaux, totalHt, totalTva };
}

module.exports = { enCentimes, versDecimal, normaliserTaux, tvaSurBase, ventiler };
