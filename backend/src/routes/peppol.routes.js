const express = require('express');
const router = express.Router();
const peppolController = require('../controllers/peppol.controller');
const { autoriser } = require('../permissions/autoriser');

// Étape 5 — droits lus dans permissions/matrice.js :
//   peppol : super-admin et admin envoient (C), le comptable consulte (L), le client n'a aucun accès.
//   entreprise : paramètres du vendeur, lus par tous les rôles internes (L), modifiés par le super-admin (M).
router.get('/facture/:id/xml', autoriser('peppol', 'L'), peppolController.generatePeppolXML);
router.post('/facture/:id/send', autoriser('peppol', 'C'), peppolController.sendPeppol);
router.get('/facture/:id/status', autoriser('peppol', 'L'), peppolController.getPeppolStatus);

router.get('/transmissions', autoriser('peppol', 'L'), peppolController.listerTransmissions);
router.get('/transmissions/:id/historique', autoriser('peppol', 'L'), peppolController.historique);
router.post('/transmissions/:id/actualiser', autoriser('peppol', 'L'), peppolController.actualiser);

router.get('/vendeur', autoriser('entreprise', 'L'), peppolController.lireVendeur);
router.put('/vendeur', autoriser('entreprise', 'M'), peppolController.modifierVendeur);

module.exports = router;
