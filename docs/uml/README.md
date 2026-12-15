# UML — Système OMC (version finale)

Diagrammes à jour avec l'application : les **4 vrais rôles** (super-admin, admin, comptable, client),
le **module comptable**, la **TVA** et **PEPPOL**. Chaque diagramme existe en image (`.png`),
avec sa source (`.dot` ou `.mmd`), et tous sont regroupés dans **`UML-OMC.pdf`**.

| Diagramme | Fichier | Image |
|---|---|---|
| Cas d'utilisation (3 parties) | `cas-utilisation.md` | `cas-utilisation-1-comptes.png`, `-2-ventes.png`, `-3-comptabilite.png` |
| Classes | `diagramme-classes.md` | `diagramme-classes.png` |
| Séquence : devis → facture → écriture | `sequence-devis-facture-ecriture.md` | `sequence-devis-facture-ecriture.png` |
| Séquence : note de crédit → écriture inverse | `sequence-note-credit-ecriture-inverse.md` | `sequence-note-credit-ecriture-inverse.png` |
| Séquence : envoi PEPPOL | `sequence-envoi-peppol.md` | `sequence-envoi-peppol.png` |
| Détail du module comptable | `comptabilite.md` | — |

L'ancien `sequence-creation-devis.md` (rôles « Commercial » et « Gestionnaire ») est remplacé
par les trois séquences ci-dessus.

## Outils
- Cas d'utilisation et classes : **Graphviz** (`dot -Tpng fichier.dot -o fichier.png`).
- Séquences : **Mermaid** (GitHub les affiche directement dans les fichiers `.md`).

## Répartition
| Partie | Personne |
|---|---|
| Cas d'utilisation | Nisrine |
| Diagramme de classes | Hajar |
| Séquences devis → facture → écriture et note de crédit → écriture inverse | Mariam |
| Séquence PEPPOL, README et PDF regroupé | Sami |
