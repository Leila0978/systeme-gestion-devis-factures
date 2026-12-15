'use strict';
/**
 * Connecteur vers la plateforme PEPPOL de test.
 * C'est le SEUL fichier à adapter si la plateforme fournie par l'enseignant a une autre forme
 * (adresse, authentification, format de réponse) : le reste du module ne dépend que des
 * quatre fonctions exportées par creerConnecteur().
 *
 * Hypothèse de travail (6.5, point 1) : API HTTP qui reçoit le XML UBL et renvoie un statut.
 *   POST {url}/documents                → { statut, reference, motif?, erreurs? }
 *   GET  {url}/documents/{reference}     → idem (consultation du statut)
 *   GET  {url}/documents?message_id={id} → idem ou 404 (recherche après délai dépassé)
 *   GET  {url}/annuaire/{participant}    → 200 si inscrit, 404 sinon
 *
 * Variables d'environnement : PEPPOL_API_URL, PEPPOL_API_KEY, PEPPOL_TIMEOUT_MS (défaut 30000).
 *
 * Deuxième plateforme : PEPPYRUS (point d'accès PEPPOL belge, https://peppyrus.be), activée par
 *   PEPPOL_FOURNISSEUR=peppyrus   PEPPOL_API_KEY=<clé API du portail Peppyrus>
 *   PEPPYRUS_API_URL (facultatif) défaut : environnement de TEST https://api.test.peppyrus.be/v1
 * Contrat Peppyrus (openapi https://api.peppyrus.be/v1/openapi.json) :
 *   POST /message  { sender, recipient, processType, documentType, fileContent (XML en base64) }
 *                  en-tête X-Api-Key → Message { id, folder: Outbox|Sent|Failed, … } ; 422 = refus (texte)
 *   GET  /message/{id}         → Message (le dossier dit où en est l'envoi)
 *   GET  /message/{id}/report  → { validationRules: [{ id, type: WARNING|FATAL, message }] }
 *   GET  /peppol/lookup?participantId=0208:…  → 200 inscrit, 404 absent
 */

class ErreurConnecteur extends Error {
  /** @param {'timeout'|'indisponible'|'http'|'reponse'} type */
  constructor(type, message, extra = {}) {
    super(message);
    this.type = type;
    Object.assign(this, extra);
  }
}

/** Ramène la réponse de la plateforme à un vocabulaire unique. */
function normaliserReponse(corps) {
  const s = String(corps.statut ?? corps.status ?? '').toLowerCase();
  let resultat;
  if (['accepte', 'accepté', 'accepted', 'ok', 'delivered', 'livre'].includes(s)) resultat = 'accepte';
  else if (['rejete', 'rejeté', 'rejected', 'refuse', 'invalid'].includes(s)) resultat = 'rejete';
  else if (['recu', 'reçu', 'received', 'pending', 'en_cours', 'queued'].includes(s)) resultat = 'recu';
  else throw new ErreurConnecteur('reponse', `Statut inconnu renvoyé par la plateforme : « ${s} »`, { brut: corps });

  const erreurs = Array.isArray(corps.erreurs ?? corps.errors) ? (corps.erreurs ?? corps.errors) : [];
  const motif = corps.motif ?? corps.reason
    ?? (erreurs.length ? erreurs.map((e) => (typeof e === 'string' ? e : `${e.regle ?? e.rule ?? ''} ${e.message ?? ''}`.trim())).join(' ; ') : null);
  return { resultat, reference: corps.reference ?? corps.id ?? null, motif, brut: corps };
}

function creerConnecteur(config = {}) {
  const fournisseur = String(config.fournisseur ?? process.env.PEPPOL_FOURNISSEUR ?? '').toLowerCase();
  if (fournisseur === 'peppyrus') return creerConnecteurPeppyrus(config);
  const delaiMs = Number(config.delaiMs ?? process.env.PEPPOL_TIMEOUT_MS ?? 30000);
  const _fetch = config.fetch ?? globalThis.fetch;

  async function appel(chemin, options = {}) {
    // Adresse et clé lues à chaque appel (et non au chargement du module) : en ligne, le simulateur
    // intégré (PEPPOL_SIMU_INTEGRE=1) ne fixe PEPPOL_API_URL qu'au démarrage du serveur.
    const url = (config.url ?? process.env.PEPPOL_API_URL ?? '').replace(/\/$/, '');
    const cle = config.cle ?? process.env.PEPPOL_API_KEY ?? '';
    if (!url) throw new ErreurConnecteur('indisponible', 'PEPPOL_API_URL non configurée');
    const ctrl = new AbortController();
    const minuteur = setTimeout(() => ctrl.abort(), delaiMs);
    let rep;
    try {
      rep = await _fetch(url + chemin, {
        ...options,
        signal: ctrl.signal,
        headers: { Accept: 'application/json', ...(cle ? { Authorization: `Bearer ${cle}` } : {}), ...(options.headers || {}) },
      });
    } catch (e) {
      if (e.name === 'AbortError') throw new ErreurConnecteur('timeout', `Réponse non reçue après ${delaiMs / 1000} s`);
      throw new ErreurConnecteur('indisponible', `Plateforme injoignable (${e.cause?.code || e.message})`);
    } finally {
      clearTimeout(minuteur);
    }
    const texte = await rep.text();
    let corps = null;
    try { corps = texte ? JSON.parse(texte) : {}; } catch { corps = { texte }; }
    return { status: rep.status, corps };
  }

  return {
    delaiMs,

    /** Envoie le XML. Renvoie { resultat: 'accepte'|'rejete'|'recu', reference, motif, brut }. */
    async envoyer({ xml, idMessage, destinataire }) {
      const { status, corps } = await appel('/documents', {
        method: 'POST',
        headers: { 'Content-Type': 'application/xml', 'X-Message-Id': idMessage, 'X-Recipient': destinataire },
        body: xml,
      });
      if (status === 400 || status === 422) {
        // Document refusé par le validateur : c'est un rejet métier, pas une panne.
        return normaliserReponse({ statut: 'rejete', ...corps });
      }
      if (status >= 500) throw new ErreurConnecteur('http', `Plateforme en erreur (HTTP ${status})`, { brut: corps });
      if (status >= 300) throw new ErreurConnecteur('http', `Réponse inattendue (HTTP ${status})`, { brut: corps });
      return normaliserReponse(corps);
    },

    /** Consulte le statut d'un envoi à partir de la référence plateforme. */
    async consulter(reference) {
      const { status, corps } = await appel(`/documents/${encodeURIComponent(reference)}`);
      if (status === 404) return null;
      if (status >= 300) throw new ErreurConnecteur('http', `Consultation impossible (HTTP ${status})`, { brut: corps });
      return normaliserReponse(corps);
    },

    /** Après un délai dépassé : la plateforme a-t-elle reçu notre message ? (Q6) */
    async rechercherParMessage(idMessage) {
      const { status, corps } = await appel(`/documents?message_id=${encodeURIComponent(idMessage)}`);
      if (status === 404) return null;
      if (status >= 300) throw new ErreurConnecteur('http', `Recherche impossible (HTTP ${status})`, { brut: corps });
      return normaliserReponse(corps);
    },

    /** Contrôle C3 : le participant est-il inscrit dans l'annuaire PEPPOL ? */
    async estDansAnnuaire(participant) {
      const { status } = await appel(`/annuaire/${encodeURIComponent(participant)}`);
      if (status === 200) return true;
      if (status === 404) return false;
      throw new ErreurConnecteur('http', `Annuaire : HTTP ${status}`);
    },
  };
}

// ------------------------------------------------------------------ PEPPYRUS
const PROCESSUS_BILLING = 'cenbii-procid-ubl::urn:fdc:peppol.eu:2017:poacc:billing:01:1.0';
const SUFFIXE_BIS3 = '##urn:cen.eu:en16931:2017#compliant#urn:fdc:peppol.eu:2017:poacc:billing:3.0::2.1';
const TYPE_DOCUMENT = {
  Invoice: `busdox-docid-qns::urn:oasis:names:specification:ubl:schema:xsd:Invoice-2::Invoice${SUFFIXE_BIS3}`,
  CreditNote: `busdox-docid-qns::urn:oasis:names:specification:ubl:schema:xsd:CreditNote-2::CreditNote${SUFFIXE_BIS3}`,
};

/** Facture ou note de crédit ? (élément racine du XML UBL) */
const racineUbl = (xml) => (/<\s*(?:\w+:)?CreditNote[\s>]/.test(xml) ? 'CreditNote' : 'Invoice');

/** Participant de l'expéditeur = EndpointID du vendeur dans le XML (ex. 0208:0123456749) */
function expediteurDuXml(xml) {
  const bloc = (xml.match(/AccountingSupplierParty>([\s\S]*?)<\/(?:\w+:)?AccountingSupplierParty/) || [])[1] || '';
  const m = bloc.match(/EndpointID\s+schemeID="([^"]+)"\s*>([^<]+)</);
  return m ? `${m[1]}:${m[2].trim()}` : null;
}

/** Message Peppyrus → vocabulaire unique du module (même forme que normaliserReponse) */
function depuisMessagePeppyrus(msg, motif = null) {
  const dossier = String(msg.folder || '').toLowerCase();
  const resultat = dossier === 'sent' ? 'accepte' : dossier === 'failed' ? 'rejete' : 'recu';
  return { resultat, reference: msg.id ?? null, motif: resultat === 'rejete' ? (motif || 'Envoi refusé par le réseau PEPPOL') : null, brut: msg };
}

function creerConnecteurPeppyrus(config = {}) {
  const url = (config.url ?? process.env.PEPPYRUS_API_URL ?? 'https://api.test.peppyrus.be/v1').replace(/\/$/, '');
  const cle = config.cle ?? process.env.PEPPOL_API_KEY ?? '';
  const delaiMs = Number(config.delaiMs ?? process.env.PEPPOL_TIMEOUT_MS ?? 30000);
  const _fetch = config.fetch ?? globalThis.fetch;

  async function appel(chemin, options = {}) {
    if (!cle) throw new ErreurConnecteur('indisponible', 'PEPPOL_API_KEY (clé Peppyrus) non configurée');
    const ctrl = new AbortController();
    const minuteur = setTimeout(() => ctrl.abort(), delaiMs);
    let rep;
    try {
      rep = await _fetch(url + chemin, {
        ...options,
        signal: ctrl.signal,
        headers: { Accept: 'application/json', 'X-Api-Key': cle, ...(options.headers || {}) },
      });
    } catch (e) {
      if (e.name === 'AbortError') throw new ErreurConnecteur('timeout', `Réponse non reçue après ${delaiMs / 1000} s`);
      throw new ErreurConnecteur('indisponible', `Peppyrus injoignable (${e.cause?.code || e.message})`);
    } finally {
      clearTimeout(minuteur);
    }
    const texte = await rep.text();
    let corps;
    try { corps = texte ? JSON.parse(texte) : {}; } catch { corps = texte; }
    if (rep.status === 401) throw new ErreurConnecteur('http', 'Clé API Peppyrus refusée (HTTP 401)', { brut: corps });
    if (rep.status === 402) throw new ErreurConnecteur('http', 'Licence Peppyrus épuisée ou inactive (HTTP 402)', { brut: corps });
    return { status: rep.status, corps };
  }

  // Motif lisible d'un envoi en échec : règles FATAL du rapport de validation
  async function motifEchec(id) {
    try {
      const { status, corps } = await appel(`/message/${encodeURIComponent(id)}/report`);
      if (status !== 200) return null;
      const fatales = (corps.validationRules || []).filter((r) => r.type === 'FATAL');
      const texte = fatales.map((r) => `${r.id} ${r.message}`).join(' ; ');
      return texte || corps.transmissionRules || null;
    } catch { return null; }
  }

  return {
    delaiMs,

    async envoyer({ xml, destinataire }) {
      const sender = config.expediteur ?? process.env.PEPPOL_EXPEDITEUR ?? expediteurDuXml(xml);
      if (!sender) throw new ErreurConnecteur('reponse', 'Identifiant PEPPOL du vendeur introuvable dans le XML');
      const { status, corps } = await appel('/message', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sender,
          recipient: destinataire,
          processType: PROCESSUS_BILLING,
          documentType: TYPE_DOCUMENT[racineUbl(xml)],
          fileContent: Buffer.from(xml, 'utf8').toString('base64'),
        }),
      });
      if (status === 400 || status === 422) {
        return { resultat: 'rejete', reference: null, motif: typeof corps === 'string' ? corps : JSON.stringify(corps), brut: corps };
      }
      if (status >= 500) throw new ErreurConnecteur('http', `Peppyrus en erreur (HTTP ${status})`, { brut: corps });
      if (status >= 300) throw new ErreurConnecteur('http', `Réponse inattendue de Peppyrus (HTTP ${status})`, { brut: corps });
      const r = depuisMessagePeppyrus(corps);
      if (r.resultat === 'rejete') r.motif = (await motifEchec(r.reference)) || r.motif;
      return r;
    },

    async consulter(reference) {
      const { status, corps } = await appel(`/message/${encodeURIComponent(reference)}`);
      if (status === 404) return null;
      if (status >= 300) throw new ErreurConnecteur('http', `Consultation impossible (HTTP ${status})`, { brut: corps });
      const r = depuisMessagePeppyrus(corps);
      if (r.resultat === 'rejete') r.motif = (await motifEchec(reference)) || r.motif;
      return r;
    },

    // Peppyrus ne connaît pas notre identifiant de message : on ne peut pas savoir s'il a reçu
    // un envoi resté sans réponse → le service demande de vérifier sur le portail avant de renvoyer.
    async rechercherParMessage() {
      throw new ErreurConnecteur('indisponible', 'Recherche par identifiant de message non proposée par Peppyrus');
    },

    async estDansAnnuaire(participant) {
      const { status } = await appel(`/peppol/lookup?participantId=${encodeURIComponent(participant)}`);
      if (status === 200) return true;
      if (status === 404 || status === 422) return false;
      throw new ErreurConnecteur('http', `Annuaire Peppyrus : HTTP ${status}`);
    },
  };
}

module.exports = { creerConnecteur, ErreurConnecteur, normaliserReponse, expediteurDuXml, racineUbl };
