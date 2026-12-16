/**
 * Droits côté écran (étape 3, B.1).
 * L'écran ne décide rien tout seul : il reçoit les droits du serveur
 * (réponse de connexion et GET /api/permissions/moi), qui les lit dans
 * backend/src/permissions/matrice.js. L'écran s'en sert seulement pour
 * cacher ce qui serait de toute façon refusé (403) par le serveur.
 */
export const LIBELLES_ROLES = {
  super_admin: 'Super-admin',
  admin: 'Admin',
  comptable: 'Comptable',
  client: 'Client'
};

export const utilisateurCourant = () => {
  try { return JSON.parse(localStorage.getItem('user') || '{}'); } catch (e) { return {}; }
};

// peut('devis', 'M') → true / false pour l'utilisateur connecté
export const peut = (ressource, action, user = utilisateurCourant()) =>
  Boolean(user && user.droits && (user.droits[ressource] || '').includes(action));

export const estConnecte = () => Boolean(localStorage.getItem('token'));

export const deconnecter = (message) => {
  localStorage.removeItem('token');
  localStorage.removeItem('user');
  // Seul un vrai texte est affiché sur la page de connexion (jamais « [object Object] »)
  if (typeof message === 'string' && message) sessionStorage.setItem('messageConnexion', message);
  window.location.href = '/login';
};
