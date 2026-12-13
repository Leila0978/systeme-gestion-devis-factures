/**
 * Jeton de connexion (JWT) — création et vérification.
 * Durée réglée dans backend/.env : JWT_EXPIRES_IN (8 heures par défaut ; elle était de 30 jours).
 * Un jeton expiré donne 401 « Session expirée : reconnectez-vous. ».
 */
const jwt = require('jsonwebtoken');

const SECRET = () => process.env.JWT_SECRET || 'votre_secret_jwt_super_securise';
const DUREE = () => process.env.JWT_EXPIRES_IN || '8h';

// Le jeton ne contient que l'identifiant du compte : le rôle est relu dans la base à chaque requête.
const creerJeton = (idUtilisateur) => jwt.sign({ id: idUtilisateur }, SECRET(), { expiresIn: DUREE() });

/**
 * Vérifie un jeton. Renvoie { id } ou lève une erreur avec .code :
 *   JETON_EXPIRE  → session expirée
 *   JETON_INVALIDE → signature fausse ou jeton illisible
 */
const verifierJeton = (jeton) => {
  try {
    return jwt.verify(jeton, SECRET());
  } catch (e) {
    const err = new Error(e.name === 'TokenExpiredError'
      ? 'Session expirée : reconnectez-vous.'
      : 'Jeton invalide : reconnectez-vous.');
    err.code = e.name === 'TokenExpiredError' ? 'JETON_EXPIRE' : 'JETON_INVALIDE';
    throw err;
  }
};

module.exports = { creerJeton, verifierJeton };
