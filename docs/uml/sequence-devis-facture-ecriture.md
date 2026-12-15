# Séquence — Devis → facture → écriture comptable

L'admin convertit un devis **accepté** en facture. Tout se passe dans **une seule transaction** : si une étape échoue, rien n'est enregistré. La facture crée automatiquement son écriture dans le journal **VEN**. Code : `backend/src/controllers/devis.controller.js` (`convertirEnFacture`) et la fonction SQL `comptabiliser_facture`.

![Séquence — Devis → facture → écriture comptable](sequence-devis-facture-ecriture.png)

## Source (Mermaid — GitHub l'affiche aussi directement)

```mermaid
sequenceDiagram
    autonumber
    actor A as Admin
    participant F as Écran React<br/>(Devis.js)
    participant API as API Express<br/>POST /api/devis/:id/convertir-facture
    participant P as autoriser('factures','C')
    participant DB as PostgreSQL<br/>(transaction)
    participant M as Service e-mail
    actor C as Client

    A->>F: Clique « Convertir en facture »<br/>(solde, acompte ou avancement + %)
    F->>API: POST + jeton JWT
    API->>P: Vérifie le rôle (matrice des droits)
    alt rôle sans le droit
        P-->>F: 403 Accès refusé
    end
    API->>DB: BEGIN
    API->>DB: SELECT devis … FOR UPDATE (verrou)
    alt devis pas « accepte » ou rien à facturer
        DB-->>API: règle refusée
        API-->>F: 422 + message clair
    end
    API->>DB: Numéro continu F-AAAA-nnn (sans trou ni doublon)
    API->>DB: INSERT facture (statut_document = brouillon)
    API->>DB: INSERT lignes (copiées du devis, avec leur taux de TVA)
    API->>DB: UPDATE facture SET statut_document = 'emise'
    Note over API,DB: triggers : montants = lignes,<br/>pas plus que le reste à facturer
    API->>DB: SELECT comptabiliser_facture(id, utilisateur)
    Note over API,DB: écriture VEN validée :<br/>400 Clients D (TTC)<br/>700 Ventes C (HT)<br/>451 TVA due C (TVA)
    DB-->>API: numéro d'écriture
    API->>DB: COMMIT
    API->>M: Envoie le PDF de la facture
    M-->>C: E-mail avec la facture
    Note over API,M: après la transaction :<br/>un échec d'e-mail n'annule pas la facture
    API-->>F: 201 « Facture F-… émise et comptabilisée (écriture VEN-…) »
    F-->>A: Affiche la facture et l'écriture
```

Refaire l'image : `npx -p @mermaid-js/mermaid-cli mmdc -i sequence-devis-facture-ecriture.mmd -o sequence-devis-facture-ecriture.png`
