# Séquence — Envoi d’une facture via PEPPOL

L'admin envoie la facture d'un client professionnel. Les contrôles **C0 à C6** sont faits avant l'envoi ; la transmission est **enregistrée avant** d'appeler la plateforme, et un index unique empêche les doublons. Code : `backend/src/peppol/` (`transmission.service.js`, `controles.js`, `ubl.js`, `connecteur.js`).

![Séquence — Envoi d’une facture via PEPPOL](sequence-envoi-peppol.png)

## Source (Mermaid — GitHub l'affiche aussi directement)

```mermaid
sequenceDiagram
    autonumber
    actor A as Admin
    participant F as Écran React<br/>(Factures.js)
    participant API as API Express<br/>POST /api/peppol/facture/:id/send
    participant S as transmission.service.js<br/>+ controles.js + ubl.js
    participant DB as PostgreSQL
    participant PL as Plateforme PEPPOL<br/>(connecteur.js → Peppyrus)

    A->>F: Clique « Envoyer via PEPPOL »
    F->>API: POST + jeton JWT
    API->>S: envoyerFacture(id, utilisateur)
    S->>S: C6 : droit peppol « C » (matrice)
    S->>DB: Lecture unique de la facture, du client et du vendeur
    S->>S: C0 vendeur complet · C1 client professionnel<br/>C2 n° d'entreprise valide · C4 montants cohérents
    S->>DB: C5 : pas de transmission active pour cette facture ?
    S->>PL: C3 : le client est-il dans l'annuaire PEPPOL ?
    alt un contrôle échoue
        S-->>F: 422 + code du contrôle (C0 à C6) et message
    end
    S->>S: Génère l'XML UBL (PEPPOL BIS Billing 3.0)
    S->>DB: INSERT transmission_peppol (statut en_attente, XML, empreinte SHA-256)
    Note over S,DB: index unique : une seule transmission active<br/>par facture → pas de doublon
    S->>PL: Envoie l'XML (id_message UUID)
    alt plateforme injoignable ou délai dépassé
        S->>DB: statut = erreur (+ motif) — renvoi possible
        S-->>F: message d'erreur
    else réponse reçue
        PL-->>S: référence + résultat
        S->>DB: statut = envoye, puis accepte ou rejete
        Note over S,DB: trigger : chaque changement de statut<br/>est noté dans transmission_peppol_evenement
        S-->>API: 200 accepté / 202 envoyé / 422 rejeté
        API-->>F: statut et message
    end
    F-->>A: Affiche le statut PEPPOL de la facture
    opt plus tard
        A->>API: POST /api/peppol/transmissions/:id/actualiser
        API->>PL: Demande le statut
        PL-->>API: accepte ou rejete
    end
```

Refaire l'image : `npx -p @mermaid-js/mermaid-cli mmdc -i sequence-envoi-peppol.mmd -o sequence-envoi-peppol.png`
