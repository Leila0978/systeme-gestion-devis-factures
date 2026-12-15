# Diagramme de classes — Système OMC

Version finale : ventes, **comptabilité** (écritures, comptes, journaux, périodes, achats),
**TVA** et **PEPPOL** compris. Chaque classe correspond à une table de la base
(`database/schema.sql` et les migrations) ; les méthodes sont les traitements du backend.

![Diagramme de classes](diagramme-classes.png)

## Lecture rapide
- **Vert — Ventes** : Client, Devis (+ LigneDevis, Avenant), Facture (+ LigneFacture), Produit, TauxTva, Notification.
  Une **note de crédit** est une Facture avec `type_document = note_credit` qui **corrige** une facture d'origine.
- **Orange — Comptabilité** : une **Ecriture** a au moins 2 **LigneEcriture** et doit être équilibrée (Σ débits = Σ crédits).
  Elle est rangée dans un **Journal** (VEN, ACH, OD, BAN, NCV, NCA) et une **Periode** (découpage d'un **Exercice**).
  Une facture, un achat ou un paiement est comptabilisé par **une seule** écriture.
  Une écriture validée n'est jamais supprimée : on la **contre-passe** (association réflexive « corrige »).
- **Bleu — Accès et PEPPOL** : Utilisateur avec un **Role** (super_admin, admin, comptable, client),
  JournalAudit, Societe (le vendeur), TransmissionPeppol et son historique de statuts.

## Refaire l'image
```
dot -Tpng diagramme-classes.dot -o diagramme-classes.png
```
