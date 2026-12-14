const express = require('express');
const router = express.Router();
const c = require('../controllers/achats.controller');
const { autoriser } = require('../permissions/autoriser');

// Droits lus dans permissions/matrice.js (ligne « achats »)
router.get('/fournisseurs', autoriser('achats', 'L'), c.listerFournisseurs);
router.post('/fournisseurs', autoriser('achats', 'C'), c.creerFournisseur);
router.get('/', autoriser('achats', 'L'), c.listerAchats);
router.post('/', autoriser('achats', 'C'), c.creerAchat);

module.exports = router;
