# Module comptable détachable — contrat d'interface

Le module comptable (écritures, achats, grand livre, balance, bilan, TVA) peut être coupé sans toucher au reste.

## Interrupteur
`MODULE_COMPTABLE` dans `backend/.env` : `1` (défaut) = activé, `0` = coupé. Redémarrer le serveur après changement.

## Ce que le reste de l'application donne au module
- Une facture émise (ou une note de crédit) : le module crée l'écriture (`comptabiliser_facture`).
- Un paiement sur une facture : le module crée l'écriture de banque (`enregistrer_paiement`).
Les points d'appel passent par `backend/src/modules/comptabilite.js` (devis vers facture, note de crédit) et par `paiement.controller.js`.

## Ce que le module fournit
Routes `/api/achats`, `/api/ecritures`, `/api/comptabilite`, `/api/tva` et les écrans Achats, Écritures, Comptabilité, État de TVA.

## Quand il est coupé (MODULE_COMPTABLE=0)
- Devis, factures, notes de crédit, PDF, e-mail et PEPPOL fonctionnent normalement.
- Aucune écriture n'est créée ; un paiement met seulement à jour le suivi de la facture.
- Les routes ci-dessus ne sont pas montées et les droits correspondants sont vides : les menus disparaissent.

## Limites
Les tables comptables restent dans la base (le module est coupé, pas désinstallé).
Les factures émises pendant une coupure ne sont pas rattrapées automatiquement quand on réactive le module.
