const express = require('express');
const router = express.Router();
const controller = require('../controllers/ecritures.controller');
const { autoriser } = require('../permissions/autoriser');

// Écritures saisies à la main (journal OD ou BAN) — matrice : comptable C L V
router.get('/comptes', autoriser('ecritures', 'L'), controller.comptes);
router.get('/', autoriser('ecritures', 'L'), controller.lister);
router.post('/', autoriser('ecritures', 'C'), controller.creer);
router.post('/:id/valider', autoriser('ecritures', 'V'), controller.valider);
// Supprimer un brouillon = annuler sa propre saisie → même droit que créer
router.delete('/:id', autoriser('ecritures', 'C'), controller.supprimer);

module.exports = router;
