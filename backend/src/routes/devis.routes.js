const express = require('express');
const router = express.Router();
const devisController = require('../controllers/devis.controller');
const { autoriser } = require('../permissions/autoriser');

// Droits lus dans permissions/matrice.js (ligne « devis »)
router.get('/', autoriser('devis', 'L'), devisController.getAllDevis);           // lire (client : les siens)
router.get('/taux', autoriser('devis', 'L'), devisController.listerTaux);          // taux proposés (21, 12, 6, 0 %)
router.get('/:id', autoriser('devis', 'L'), devisController.getDevisById);
router.get('/:id/reste', autoriser('devis', 'L'), devisController.resteAFacturer);   // reste à facturer
router.post('/', autoriser('devis', 'C'), devisController.createDevis);          // créer (client : sa demande)
router.put('/:id', autoriser('devis', 'M'), devisController.updateDevis);        // modifier
router.delete('/:id', autoriser('devis', 'M'), devisController.deleteDevis);
router.patch('/:id/statut', autoriser('devis', 'M'), devisController.updateStatut);   // admin : brouillon / envoyé
router.patch('/:id/reponse', autoriser('reponse_devis', 'V'), devisController.repondreDevis); // client : accepte / refuse
router.patch('/:id/lignes/:idLigne/taux', autoriser('devis', 'M'), devisController.changerTauxLigne); // l'admin choisit le taux
router.post('/:id/convertir-facture', autoriser('factures', 'C'), devisController.convertirEnFacture);

module.exports = router;
