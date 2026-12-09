const express = require('express');
const router = express.Router();
const tvaController = require('../controllers/tva.controller');
const { protect, authorize } = require('../middleware/auth.middleware');

// Droits : matrice des rôles du livrable 2 (tableau 5.1)
//   État de TVA (lecture, export)  : Comptable, Admin, Super-admin
//   Paramètre de périodicité (modif.) : Comptable uniquement
//   Client : aucun accès (403)
const LECTURE = ['comptable', 'admin', 'super_admin'];

router.get('/etat', protect, authorize(...LECTURE), tvaController.getEtat);
router.get('/parametres', protect, authorize(...LECTURE), tvaController.getParametres);
router.put('/parametres', protect, authorize('comptable'), tvaController.updateParametres);

module.exports = router;
