# Diagrammes de cas d'utilisation — Système OMC

Les acteurs sont **les 4 rôles réels de l'application**, tels qu'ils sont écrits dans
`backend/src/permissions/matrice.js` : **Super-admin, Admin, Comptable, Client**.
Les anciens rôles « Commercial » et « Gestionnaire » n'existent pas dans l'application : ils ont été retirés.

Pour rester lisible, le diagramme est découpé en 3 parties.

## 1/3 — Comptes et accès
![Cas d'utilisation — comptes et accès](cas-utilisation-1-comptes.png)

## 2/3 — Ventes (devis, factures, PEPPOL)
![Cas d'utilisation — ventes](cas-utilisation-2-ventes.png)

## 3/3 — Module comptable
![Cas d'utilisation — comptabilité](cas-utilisation-3-comptabilite.png)

## Qui fait quoi (d'après la matrice des droits)

| Acteur | Cas d'utilisation principaux |
|---|---|
| Super-admin | Tout ce que fait l'admin (il **hérite** de l'admin) + gérer les comptes et les rôles, consulter le journal d'audit, modifier la fiche de l'entreprise |
| Admin | Gérer clients et produits, créer et modifier les devis, **envoyer le devis au client**, convertir un devis accepté en facture, créer une note de crédit, envoyer une facture via PEPPOL, **enregistrer un paiement reçu**, saisir une facture d'achat, consulter les états |
| Comptable | **Consulter les factures**, saisir une facture d'achat, créer et valider une écriture, consulter les états. *(Prévu : gérer le plan comptable / journaux / TVA, contre-passer une écriture, rembourser une note de crédit, clôturer une période.)* |
| Client | S'inscrire, demander un devis, **accepter ou refuser un devis**, consulter ses devis et factures (PDF), consulter et modifier sa fiche |
| Plateforme PEPPOL | Reçoit l'XML UBL des factures envoyées |
| Service e-mail | Envoie le PDF de la facture au client |

**Précondition** : un devis ne peut être converti en facture que s'il a été **accepté par le client**
(c'est une précondition, pas un «include»).

**Journal d'audit** : chaque modification de la fiche de l'entreprise est **écrite** dans le journal d'audit
(la consultation du journal est un cas séparé, réservé au super-admin).

**(prévu)** : cas d'utilisation dessinés en gris pointillé, pas encore disponibles dans l'application.

**«include» Comptabiliser automatiquement** : chaque facture, note de crédit, achat, paiement ou
remboursement crée tout seul son écriture (journaux VEN, NCV, ACH, BAN).

## Refaire les images
Les sources sont les fichiers `.dot` (Graphviz). Dans ce dossier :
```
dot -Tpng cas-utilisation-1-comptes.dot -o cas-utilisation-1-comptes.png
dot -Tpng cas-utilisation-2-ventes.dot -o cas-utilisation-2-ventes.png
dot -Tpng cas-utilisation-3-comptabilite.dot -o cas-utilisation-3-comptabilite.png
```
(`acteur.png` doit rester dans le même dossier.)
