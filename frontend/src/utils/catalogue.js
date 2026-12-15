/**
 * Catalogue indicatif d'Anneessens & Co, partagé par la page Produits et le formulaire de devis
 * (avant : deux listes différentes, une dans chaque page).
 * Les prix sont HTVA. Un devis peut aussi contenir des postes libres.
 */
export const PRODUITS = [
  { id: 1, nom: 'Panneau Solaire Monocristallin 305W', prix: 224.95, categorie: 'panneau', desc: 'Haute efficacité, idéal pour les installations résidentielles' },
  { id: 2, nom: 'Aiko 445Wp Lichtgewicht', prix: 139.63, categorie: 'panneau', desc: 'Panneau léger, design moderne noir et blanc' },
  { id: 3, nom: 'Panneau Solaire Polycristallin 270W', prix: 164.95, categorie: 'panneau', desc: 'Excellent rapport qualité-prix' },
  { id: 4, nom: 'Onduleur Phoenix 12V/500W', prix: 189.0, categorie: 'onduleur', desc: 'Convertisseur pour systèmes solaires autonomes' },
  { id: 5, nom: 'Batterie Lithium 12.8V 200Ah', prix: 1299.0, categorie: 'batterie', desc: 'Stockage haute capacité, suivi par Bluetooth' },
];

export const CATEGORIES = { panneau: 'Panneau solaire', onduleur: 'Onduleur', batterie: 'Stockage' };
