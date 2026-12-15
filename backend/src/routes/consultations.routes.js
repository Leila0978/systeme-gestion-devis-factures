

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

// Étape 4 : écrans comptables
router.get('/exercices', autoriser('etats', 'L'), controller.getExercices);
router.post('/exercices', autoriser('comptabilite', 'C'), controller.creerExercice); // exercice à date de début libre
router.get('/journaux', autoriser('etats', 'L'), controller.getJournaux);
router.get('/etats', autoriser('etats', 'L'), controller.getEtats);
// B.4.2 : Compte de resultats par periode
router.get('/resultat',
    autoriser('etats', 'L'),
    controller.getResultat
);

module.exports = router;
