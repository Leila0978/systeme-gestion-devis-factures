/**
 * Menus par rôle : une entrée n'apparaît que si le rôle a le droit demandé.
 * Pour ajouter une entrée, on ajoute une ligne ici (ressource + action de la matrice).
 */
import { peut } from './droits';

export const MENU = [
  { chemin: '/dashboard', libelle: 'Tableau de bord', icone: '📊' },
  { chemin: '/comptes', libelle: 'Comptes et rôles', icone: '🔐', ressource: 'utilisateurs', action: 'L' },
  { chemin: '/clients', libelle: 'Clients', icone: '👥', ressource: 'clients', action: 'L', pasPourClient: true },
  { chemin: '/collaborateurs', libelle: 'Collaborateurs', icone: '👔', ressource: 'utilisateurs', action: 'L' },
  { chemin: '/devis', libelle: 'Devis', icone: '📄', ressource: 'devis', action: 'L' },
  { chemin: '/factures', libelle: 'Factures', icone: '🧾', ressource: 'factures', action: 'L' },
  { chemin: '/achats', libelle: 'Achats', icone: '🛒', ressource: 'achats', action: 'L' },
  { chemin: '/comptabilite', libelle: 'Comptabilité', icone: '📒', ressource: 'etats', action: 'L' },
  { chemin: '/ecritures', libelle: 'Écritures', icone: '✍️', ressource: 'ecritures', action: 'L' },
  { chemin: '/tva', libelle: 'État de TVA', icone: '📈', ressource: 'etats', action: 'L' },
  { chemin: '/produits', libelle: 'Produits', icone: '☀️', ressource: 'produits', action: 'L' }
];

export const menuPour = (user) => MENU.filter((m) => {
  if (m.pasPourClient && user.role === 'client') return false;
  return !m.ressource || peut(m.ressource, m.action, user);
});
