const express = require('express');
const router = express.Router();
const c = require('../controllers/paiement.controller');
const { autoriser } = require('../permissions/autoriser');

// Droits lus dans permissions/matrice.js (ligne « paiements »)
router.get('/', autoriser('paiements', 'L'), c.lister);   // ?facture=ID pour une seule facture

module.exports = router;
