const express = require('express');
const router = express.Router();
const factureController = require('../controllers/facture.controller');
const { autoriser } = require('../permissions/autoriser');

router.get('/', autoriser('factures', 'L'), factureController.getAllFactures);   // client : les siennes
router.get('/:id/lignes', autoriser('factures', 'L'), factureController.getLignes);
router.post('/:id/note-credit', autoriser('factures', 'C'), factureController.creerNoteCredit); // admin : note de crédit
router.get('/:id/pdf', autoriser('factures', 'L'), factureController.generatePDF);

module.exports = router;
