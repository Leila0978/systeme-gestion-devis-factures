# Séquence — Note de crédit → écriture inverse

L'admin crée une note de crédit sur une facture émise. La note crée une **écriture inverse** dans le journal **NCV** (les débits et crédits de la facture sont inversés). Le bloc *opt* **(prévu)** montre les deux autres écritures inverses du comptable : **remboursement** (400 D / 550 C) et **contre-passation**. Les fonctions existent déjà dans la base ; les boutons arrivent avec le patch des écritures inverses. Code : `facture.controller.js` (`creerNoteCredit`), fonctions SQL `comptabiliser_facture`, `enregistrer_remboursement`, `contre_passer`.

![Séquence — Note de crédit → écriture inverse](sequence-note-credit-ecriture-inverse.png)

## Source (Mermaid — GitHub l'affiche aussi directement)

```mermaid
sequenceDiagram
    autonumber
    actor A as Admin
    participant F as Écran React<br/>(Factures.js)
    participant API as API Express<br/>POST /api/factures/:id/note-credit
    participant DB as PostgreSQL<br/>(transaction)
    actor K as Comptable

    A->>F: « Note de crédit » sur une facture émise<br/>(motif + montant HT par ligne)
    F->>API: POST + jeton JWT
    API->>API: autoriser('factures','C')<br/>motif obligatoire, sinon 422
    API->>DB: BEGIN
    API->>DB: SELECT facture d'origine FOR UPDATE
    alt pas une facture émise
        API-->>F: 422 « seule une facture émise peut être corrigée »
    end
    API->>DB: Numéro continu NC-AAAA-nnn
    API->>DB: INSERT note (type_document = note_credit,<br/>id_facture_corrigee = facture d'origine, brouillon)
    API->>DB: INSERT lignes (même taux de TVA que chaque ligne)
    API->>DB: UPDATE note SET statut_document = 'emise'
    Note over API,DB: trigger RF-5 : la note ne peut pas<br/>dépasser le reste de la facture
    API->>DB: SELECT comptabiliser_facture(id_note, utilisateur)
    Note over API,DB: écriture INVERSE dans le journal NCV :<br/>700 Ventes D (HT)<br/>451 TVA due D (TVA)<br/>400 Clients C (TTC)<br/>liée à l'écriture d'origine si la note annule tout
    API->>DB: UPDATE facture d'origine : montant_restant diminue
    API->>DB: COMMIT
    API-->>F: 201 « Note NC-… émise et comptabilisée »

    opt (prévu) écritures inverses du comptable — boutons ajoutés par le patch des écritures inverses
        K->>API: Rembourser la note si la facture était déjà payée (date, montant, référence du virement)
        API->>DB: SELECT enregistrer_remboursement(…)
        Note over API,DB: écriture BAN : 400 Clients D / 550 Banque C<br/>refus si le total remboursé dépasse la note (RB-2)
        K->>API: Contre-passer une écriture validée (motif)
        API->>DB: SELECT contre_passer(id_ecriture, date, motif, utilisateur)
        Note over API,DB: nouvelle écriture : chaque débit devient crédit<br/>et inversement — une seule contre-passation (RM-4)
    end
```

Refaire l'image : `npx -p @mermaid-js/mermaid-cli mmdc -i sequence-note-credit-ecriture-inverse.mmd -o sequence-note-credit-ecriture-inverse.png`
