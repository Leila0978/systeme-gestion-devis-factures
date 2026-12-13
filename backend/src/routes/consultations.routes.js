

const express = require('express');
const router = express.Router();

const controller = require('../controllers/consultations.controller');
const { autoriser } = require('../permissions/autoriser');

// B.4.1 : Grand livre
router.get('/grand-livre',
    autoriser('etats', 'L'),
    controller.getGrandLivre
);

// B.4.1 : Balance comptable
router.get('/balance',
    autoriser('etats', 'L'),
    controller.getBalance
);

// B.4.2 : Bilan a une date donnee
router.get('/bilan',
    autoriser('etats', 'L'),
    controller.getBilan
);

module.exports = router;
