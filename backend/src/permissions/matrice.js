/**
 * MATRICE DES DROITS — Étape 3, partie B.1
 * ----------------------------------------
 * Seul endroit où les droits sont écrits. Le serveur (autoriser.js) et l'écran
 * (via GET /api/permissions/moi) lisent ce fichier : pour changer un droit,
 * on modifie une ligne ici, sans toucher au reste du code.
 *
 * Actions : C = créer, L = lire, M = modifier, V = valider.
 * Source : livrable 2, partie 5 (tableau 5.1), corrigé en A.1.2.
 */

const ROLES = ['super_admin', 'admin', 'comptable', 'client'];

const LIBELLES_ROLES = {
  super_admin: 'Super-admin',
  admin: 'Admin',
  comptable: 'Comptable',
  client: 'Client'
};

// Rôles que le super-admin peut attribuer depuis la page « Comptes et rôles »
// (un compte client reste lié à sa fiche client : il ne reçoit pas de rôle interne).
const ROLES_INTERNES = ['super_admin', 'admin', 'comptable'];

const MATRICE = {
  //  ressource            super_admin  admin   comptable  client
  utilisateurs:          { super_admin: 'CLM', admin: 'L',   comptable: '',    client: ''   },
  audit:                 { super_admin: 'L',   admin: '',    comptable: '',    client: ''   },
  entreprise:            { super_admin: 'CLM', admin: 'L',   comptable: 'L',   client: ''   },
  // Demande du prof (point 4) : le comptable ne voit que les factures, plus les clients ni les devis
  clients:               { super_admin: 'CLM', admin: 'CLM', comptable: '',    client: 'LM' },
  devis:                 { super_admin: 'CLM', admin: 'CLM', comptable: '',    client: 'CL' },
  // Demande du prof : c'est le CLIENT qui accepte ou refuse son devis (V = valider), pas l'admin
  reponse_devis:         { super_admin: '',    admin: '',    comptable: '',    client: 'V'  },
  factures:              { super_admin: 'CL',  admin: 'CL',  comptable: 'L',   client: 'L'  },
  peppol:                { super_admin: 'CL',  admin: 'CL',  comptable: 'L',   client: ''   },
  // Demande du prof : l'admin enregistre le paiement reçu ; le comptable le consulte
  paiements:             { super_admin: 'CL',  admin: 'CL',  comptable: 'L',   client: ''   },
  // Fournisseurs et factures d'achat (sans devis)
  achats:                { super_admin: 'CL',  admin: 'CL',  comptable: 'CL',  client: ''   },
  produits:              { super_admin: 'CLM', admin: 'CLM', comptable: 'L',   client: 'L'  },
  // Plan comptable, journaux, paramètres TVA, périodes
  // Demande du prof : seuls le comptable et le super-admin voient la comptabilité et la TVA (plus l'admin)
  comptabilite:          { super_admin: 'L',   admin: '',    comptable: 'CLM', client: ''   },
  // Écritures et lignes d'écriture (pas de suppression : correction par contre-écriture)
  ecritures:             { super_admin: 'L',   admin: '',    comptable: 'CLV', client: ''   },
  cloture:               { super_admin: '',    admin: '',    comptable: 'V',   client: ''   },
  // Grand livre, balance, bilan, résultat, état de TVA
  etats:                 { super_admin: 'L',   admin: '',    comptable: 'L',   client: ''   }
};

const LIBELLES_RESSOURCES = {
  utilisateurs: 'Comptes et rôles',
  audit: "Journal d'audit",
  entreprise: "Fiche de l'entreprise",
  clients: 'Clients',
  devis: 'Devis',
  reponse_devis: 'Accepter ou refuser un devis',
  factures: 'Factures',
  peppol: 'Envoi PEPPOL',
  paiements: 'Paiements reçus',
  achats: "Fournisseurs et factures d'achat",
  produits: 'Produits',
  comptabilite: 'Comptabilité',
  ecritures: 'Écritures',
  cloture: "Clôture d'une période",
  etats: 'États comptables et TVA'
};

const LIBELLES_ACTIONS = { C: 'créer', L: 'lire', M: 'modifier', V: 'valider' };

// Pour le client, ces ressources sont limitées à SES documents (filtre dans la requête à la base).
const LIMITE_AUX_SIENS = { client: ['clients', 'devis', 'factures'] };

// « Champs limités » : le comptable voit les données de facturation des clients,
// sans le téléphone, l'e-mail ni les notes.
const CHAMPS_CLIENT_POUR_COMPTABLE = [
  'id_client', 'nom', 'prenom', 'adresse', 'ville', 'code_postal', 'pays', 'numero_tva', 'type_client'
];

const peut = (role, ressource, action) =>
  Boolean(MATRICE[ressource] && (MATRICE[ressource][role] || '').includes(action));

const droitsDuRole = (role) => {
  const droits = {};
  const compta = require('../modules/comptabilite');
  Object.keys(MATRICE).forEach((r) => {
    // Module comptable coupé : ces ressources n'ont plus aucun droit, les menus disparaissent
    droits[r] = (!compta.actif() && compta.RESSOURCES_COMPTABLES.includes(r)) ? '' : (MATRICE[r][role] || '');
  });
  return droits;
};

module.exports = {
  ROLES, ROLES_INTERNES, LIBELLES_ROLES, MATRICE, LIBELLES_RESSOURCES, LIBELLES_ACTIONS,
  LIMITE_AUX_SIENS, CHAMPS_CLIENT_POUR_COMPTABLE, peut, droitsDuRole
};
