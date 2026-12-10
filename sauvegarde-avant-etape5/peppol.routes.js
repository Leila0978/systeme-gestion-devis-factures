const express = require('express');
const router = express.Router();
const peppolController = require('../controllers/peppol.controller');
const { autoriser } = require('../permissions/autoriser');

// Envoi PEPPOL : super-admin et admin envoient (C), le comptable consulte (L), le client n'a aucun accès.
router.get('/facture/:id/xml', autoriser('peppol', 'L'), peppolController.generatePeppolXML);
router.post('/facture/:id/send', autoriser('peppol', 'C'), peppolController.sendPeppol);
router.get('/facture/:id/status', autoriser('peppol', 'L'), peppolController.getPeppolStatus);

module.exports = router;
