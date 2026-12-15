const express = require('express');
const router = express.Router();
const factureController = require('../controllers/facture.controller');
const { autoriser } = require('../permissions/autoriser');
const paiementController = require('../controllers/paiement.controller');

router.get('/', autoriser('factures', 'L'), factureController.getAllFactures);   // client : les siennes
router.get('/:id/lignes', autoriser('factures', 'L'), factureController.getLignes);
router.post('/:id/note-credit', autoriser('factures', 'C'), factureController.creerNoteCredit); // admin : note de crédit
router.post('/:id/paiement', autoriser('paiements', 'C'), paiementController.enregistrer); // comptable : paiement reçu
router.get('/:id/pdf', autoriser('factures', 'L'), factureController.generatePDF);   // PDF archivé à l'émission
router.get('/:id/archive', autoriser('factures', 'L'), factureController.verifierArchive); // point 2 : empreinte intacte ?

module.exports = router;
