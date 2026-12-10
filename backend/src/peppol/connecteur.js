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
  const url = (config.url ?? process.env.PEPPOL_API_URL ?? '').replace(/\/$/, '');
  const cle = config.cle ?? process.env.PEPPOL_API_KEY ?? '';
  const delaiMs = Number(config.delaiMs ?? process.env.PEPPOL_TIMEOUT_MS ?? 30000);
  const _fetch = config.fetch ?? globalThis.fetch;

  async function appel(chemin, options = {}) {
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

module.exports = { creerConnecteur, ErreurConnecteur, normaliserReponse };
