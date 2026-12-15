/** Classes du plan comptable minimum normalisé belge (PCMN). */
export const CLASSES_PCMN = {
  1: "Fonds propres, provisions et dettes à plus d'un an",
  2: "Frais d'établissement, actifs immobilisés et créances à plus d'un an",
  3: 'Stocks et commandes en cours',
  4: "Créances et dettes à un an au plus",
  5: 'Placements de trésorerie et valeurs disponibles',
  6: 'Charges',
  7: 'Produits'
};

// Recherche sans accents ni majuscules, par numéro (début) ou par libellé
const simple = (v) => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
export const chercherComptes = (comptes, texte) => {
  const t = simple(texte).trim();
  if (!t) return comptes;
  return comptes.filter((c) => String(c.numero).startsWith(t) || simple(c.libelle).includes(t) || simple(`${c.numero} ${c.libelle}`).startsWith(t));
};

// [[classe, comptes], …] dans l'ordre des classes
export const parClasse = (comptes) => {
  const groupes = {};
  comptes.forEach((c) => { (groupes[c.classe] = groupes[c.classe] || []).push(c); });
  return Object.entries(groupes).sort(([a], [b]) => a - b);
};
