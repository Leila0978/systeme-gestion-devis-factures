/**
 * Contrôle d'accès réutilisable — une ligne par route :
 *     router.get('/', autoriser('devis', 'L'), devisController.getAllDevis);
 *
 * 1. Vérifie le jeton (401 si absent, expiré ou falsifié).
 * 2. Relit le compte et son rôle dans la base (jamais dans la requête ni dans le jeton).
 * 3. Consulte la matrice (matrice.js) : 403 si le rôle n'a pas le droit, AVANT d'agir.
 */
const Utilisateur = require('../models/Utilisateur');
const { verifierJeton } = require('./jeton');
const { peut, LIBELLES_ROLES, LIBELLES_RESSOURCES, LIBELLES_ACTIONS } = require('./matrice');

const refus401 = (res, message, code) => res.status(401).json({ success: false, code, message });

// Étape 1 + 2 : utilisateur connecté (remplace l'ancien « protect »)
const connecte = async (req, res, next) => {
  const entete = req.headers.authorization || '';
  const jeton = entete.startsWith('Bearer ') ? entete.slice(7) : null;
  if (!jeton) return refus401(res, 'Non connecté : jeton manquant.', 'JETON_MANQUANT');

  let contenu;
  try {
    contenu = verifierJeton(jeton);
  } catch (e) {
    return refus401(res, e.message, e.code);
  }

  try {
    const utilisateur = await Utilisateur.findByPk(contenu.id, { attributes: { exclude: ['mot_de_passe'] } });
    if (!utilisateur) return refus401(res, 'Compte introuvable : reconnectez-vous.', 'COMPTE_INCONNU');
    if (utilisateur.actif === false) return refus401(res, 'Compte désactivé.', 'COMPTE_DESACTIVE');
    req.user = utilisateur;
    return next();
  } catch (e) {
    return res.status(500).json({ success: false, message: "Erreur serveur lors de l'authentification" });
  }
};

// Étape 3 : droit dans la matrice
const verifierDroit = (ressource, action) => (req, res, next) => {
  const role = req.user && req.user.role;
  if (peut(role, ressource, action)) return next();
  return res.status(403).json({
    success: false,
    code: 'ACCES_REFUSE',
    message: `Accès refusé : le rôle ${LIBELLES_ROLES[role] || role} ne peut pas ${LIBELLES_ACTIONS[action] || action} « ${LIBELLES_RESSOURCES[ressource] || ressource} ».`
  });
};

const autoriser = (ressource, action) => [connecte, verifierDroit(ressource, action)];

module.exports = { autoriser, connecte, verifierDroit };
