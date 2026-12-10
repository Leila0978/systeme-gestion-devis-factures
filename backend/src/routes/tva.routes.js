const express = require('express');
const router = express.Router();
const tvaController = require('../controllers/tva.controller');
const { autoriser } = require('../permissions/autoriser');

// Droits lus dans permissions/matrice.js :
//   État de TVA (lecture, export)  → ligne « etats »        : Comptable, Admin, Super-admin
//   Paramètre de périodicité (modif.) → ligne « comptabilite » (M) : Comptable uniquement
//   Client : aucun accès (403)
router.get('/etat', autoriser('etats', 'L'), tvaController.getEtat);
router.get('/parametres', autoriser('etats', 'L'), tvaController.getParametres);
router.put('/parametres', autoriser('comptabilite', 'M'), tvaController.updateParametres);

module.exports = router;
