# UML - Module comptable

Diagrammes du module comptable (comptabilité en partie double). Voir aussi `docs/ARCHITECTURE.md` (section Module comptable) et `docs/MODULE-COMPTABLE.md`.

## Diagramme de classes

```plantuml
@startuml
skinparam classAttributeIconSize 0

class Exercice {
  id_exercice
  date_debut
  date_fin
  cloture
}
class Periode {
  id_periode
  type
  date_debut
  date_fin
  date_limite_modification
  date_cloture
}
class Journal {
  id_journal
  code
  libelle
  actif
}
class CompteComptable {
  id_compte
  numero
  libelle
  classe
  type
  actif
}
class Ecriture {
  id_ecriture
  numero
  date_ecriture
  libelle
  statut
  date_validation
  --
  +valider()
  +contrePasser()
}
class LigneEcriture {
  id_ligne_ecriture
  debit
  credit
  libelle
}
class Facture
class NoteCredit
class Paiement
class Fournisseur {
  id_fournisseur
  nom
  numero_tva
  iban
}
class FactureAchat {
  id_facture_achat
  numero_fournisseur
  date_facture
  date_echeance
  montant_ht
  tva_deductible
  montant_ttc
}
class TauxTVA {
  id_taux
  taux
  regime
  libelle
}

Exercice "1" -- "*" Periode : contient >
Periode "1" -- "*" Ecriture : classe >
Journal "1" -- "*" Ecriture : regroupe >
Ecriture "1" *-- "2..*" LigneEcriture : composée de >
CompteComptable "1" -- "*" LigneEcriture : imputée sur >
Facture "1" -- "*" Ecriture : génère >
NoteCredit "1" -- "*" Ecriture : génère >
Paiement "1" -- "*" Ecriture : génère >
Fournisseur "1" -- "*" FactureAchat : émet >
FactureAchat "1" -- "*" Ecriture : génère >
Ecriture "0..1" -- "0..1" Ecriture : corrige (contre-passation) >
@enduml
```

Règles : une écriture validée est équilibrée (total débit = total crédit) et ses lignes ne sont plus modifiables.

## Diagramme de séquence : de la facture au bilan

```plantuml
@startuml
actor Comptable
participant "Interface (React)" as UI
participant "API (Express)" as API
database "PostgreSQL" as DB

Comptable -> UI : convertir un devis en facture
UI -> API : POST /api/devis/:id/convertir-facture
API -> DB : créer la facture
API -> DB : comptabiliser_facture()
DB --> API : écriture VEN (clients / ventes / TVA à payer)
API --> UI : facture créée

Comptable -> UI : enregistrer un paiement
UI -> API : POST /api/paiements
API -> DB : enregistrer_paiement()
DB --> API : écriture BAN (banque / clients)

Comptable -> UI : consulter le bilan à une date
UI -> API : GET /api/comptabilite/bilan
API -> DB : fn_bilan_a_date(exercice, date)
DB --> API : actif / passif
API --> UI : bilan équilibré
@enduml
```
