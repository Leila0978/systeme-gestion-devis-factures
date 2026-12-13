/**
 * « Les siens » : pour un compte client, retrouve SA fiche client.
 * Le filtre est appliqué dans la requête à la base (jamais seulement à l'écran).
 */
const { Op } = require('sequelize');
const { Client } = require('../models');
const { LIMITE_AUX_SIENS } = require('./matrice');

const estLimite = (user, ressource) => (LIMITE_AUX_SIENS[user.role] || []).includes(ressource);

const ficheClientDe = (user) => Client.findOne({
  where: { [Op.or]: [{ id_utilisateur: user.id_utilisateur }, { email: user.email }] }
});

// Renvoie l'id_client à imposer dans le WHERE, ou null si le rôle voit tout.
// Un client sans fiche reçoit -1 (aucun résultat).
const filtreClient = async (user, ressource) => {
  if (!estLimite(user, ressource)) return null;
  const fiche = await ficheClientDe(user);
  return fiche ? fiche.id_client : -1;
};

const refusAutreClient = (res) => res.status(403).json({
  success: false, code: 'ACCES_REFUSE',
  message: "Accès refusé : ce document appartient à un autre client."
});

module.exports = { estLimite, ficheClientDe, filtreClient, refusAutreClient };
