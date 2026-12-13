/**
 * Ancien point d'entrée gardé pour compatibilité.
 * Depuis l'étape 3 (B.1), le contrôle se fait avec permissions/autoriser.js :
 *   - « protect » = utilisateur connecté (401 si jeton manquant, expiré ou falsifié ;
 *     un jeton expiré donne « Session expirée : reconnectez-vous. »)
 *   - « authorize » garde le contrôle par liste de rôles, en 403.
 * Pour une nouvelle route, utiliser autoriser('ressource', 'action').
 */
const { connecte } = require('../permissions/autoriser');

exports.protect = connecte;

exports.authorize = (...roles) => (req, res, next) => {
  if (!roles.includes(req.user.role)) {
    return res.status(403).json({
      success: false,
      code: 'ACCES_REFUSE',
      message: `Accès refusé : le rôle ${req.user.role} n'est pas autorisé à accéder à cette ressource`
    });
  }
  next();
};

module.exports = exports;
