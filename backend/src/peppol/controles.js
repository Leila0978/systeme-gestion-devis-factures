'use strict';
/**
 * Contrôles avant envoi (tableau 6.7). Si l'un échoue, rien n'est envoyé.
 *
 *  C0  Paramètres du vendeur complets et valides (précondition de SC-4)
 *  C1  Client professionnel (sinon : PDF par e-mail, pas de PEPPOL)
 *  C2  N° d'entreprise du client présent et valide (clé mod 97)
 *  C3  Client présent dans l'annuaire PEPPOL (E1)
 *  C4  Facture non vide et montants cohérents
 *  C5  Pas de transmission active (en_attente, envoye, accepte)
 *  C6  Droit « peppol » dans la matrice des permissions (permissions/matrice.js)
 *
 * Ordre d'exécution : C6 d'abord (403 sans détail, on ne révèle rien),
 * puis les contrôles locaux, et C3 en dernier car il appelle la plateforme.
 */
const { bceValide, tvaBelgeValide, ibanValide } = require('./identifiants');
const { enCentimes } = require('./montants');

class ErreurPeppol extends Error {
  constructor(status, code, message, extra = {}) {
    super(message);
    this.status = status;
    this.code = code;
    Object.assign(this, extra);
  }
}

const MESSAGES = {
  C0: 'Paramètres du vendeur incomplets ou invalides : complétez-les avant tout envoi PEPPOL.',
  C1: 'Client particulier : la facture est envoyée en PDF par e-mail, pas via PEPPOL.',
  C2: "Numéro de TVA du client absent ou invalide : il faut « BE » suivi du numéro d'entreprise (10 chiffres, clé de contrôle juste).",
  C3: 'Ce client ne peut pas encore recevoir de factures PEPPOL.',
  C4: 'Facture vide ou montants incohérents.',
  C6: 'Accès refusé.',
};

/** @param {boolean} autorise  résultat de peut(role, 'peppol', action) */
function c6Droits(autorise) {
  if (!autorise) {
    throw new ErreurPeppol(403, 'C6', MESSAGES.C6);
  }
}

function c0Vendeur(vendeur) {
  const manquants = [];
  if (!vendeur) throw new ErreurPeppol(422, 'C0', MESSAGES.C0, { details: ['parametre_vendeur absent'] });
  for (const champ of ['raison_sociale', 'numero_entreprise', 'numero_tva', 'rue', 'code_postal', 'ville', 'pays', 'iban']) {
    if (!vendeur[champ] || !String(vendeur[champ]).trim()) manquants.push(champ);
  }
  if (vendeur.numero_entreprise && !bceValide(vendeur.numero_entreprise)) manquants.push('numero_entreprise (clé)');
  if (vendeur.numero_tva && !tvaBelgeValide(vendeur.numero_tva)) manquants.push('numero_tva');
  if (vendeur.iban && !ibanValide(vendeur.iban)) manquants.push('iban (clé)');
  if (manquants.length) throw new ErreurPeppol(422, 'C0', MESSAGES.C0, { details: manquants });
}

function c1Professionnel(client) {
  if (client.type !== 'professionnel') {
    throw new ErreurPeppol(422, 'C1', MESSAGES.C1, { canal: 'pdf' });
  }
}

function c2NumeroEntreprise(client) {
  if (!client.numeroEntreprise || !bceValide(client.numeroEntreprise)) {
    throw new ErreurPeppol(422, 'C2', MESSAGES.C2);
  }
}

/** C4 : au moins une ligne ; Σ lignes = HT ; Σ TVA par taux = TVA ; HT + TVA = TTC. Aussi utilisé avant chaque PDF. */
function c4Coherence(doc) {
  const { lignes, ventilation, facture } = doc;
  const ecarts = [];
  if (!lignes.length) ecarts.push('aucune ligne');
  for (const l of lignes) {
    const attendu = Math.round(enCentimes(l.quantite) * enCentimes(l.prix_unitaire) / 100);
    if (attendu !== enCentimes(l.montant_ht)) ecarts.push(`ligne ${l.ordre} : quantité × prix ≠ montant`);
  }
  const ht = enCentimes(facture.montantHt);
  const tva = enCentimes(facture.montantTva);
  const ttc = enCentimes(facture.montantTtc);
  if (ventilation.totalHt !== ht) ecarts.push('somme des lignes ≠ montant_ht');
  if (ventilation.totalTva !== tva) ecarts.push('somme de la TVA par taux ≠ montant_tva');
  if (ht + tva !== ttc) ecarts.push('HT + TVA ≠ TTC');
  if (ecarts.length) throw new ErreurPeppol(422, 'C4', MESSAGES.C4, { details: ecarts });
}

async function c5PasDeTransmissionActive(db, idFacture) {
  const { rows } = await db.query(
    `SELECT id_transmission, statut, reference_plateforme, envoye_le, cree_le
       FROM transmission_peppol
      WHERE id_facture = $1 AND statut IN ('en_attente', 'envoye', 'accepte')`,
    [idFacture],
  );
  if (rows.length) throw erreurDejaTransmise(rows[0]);
}

function erreurDejaTransmise(t) {
  const quand = t.envoye_le || t.cree_le;
  const date = quand ? new Date(quand).toLocaleString('fr-BE', { timeZone: 'Europe/Brussels' }) : '…';
  const msg = `Facture déjà transmise le ${date} (référence ${t.reference_plateforme || 'en attente'}).`;
  return new ErreurPeppol(422, 'C5', msg, {
    transmission: { id: t.id_transmission, statut: t.statut, reference: t.reference_plateforme, le: quand },
  });
}

async function c3Annuaire(connecteur, client) {
  const participant = `0208:${client.numeroEntreprise}`;
  let present;
  try {
    present = await connecteur.estDansAnnuaire(participant);
  } catch (e) {
    throw new ErreurPeppol(503, 'C3', "Annuaire PEPPOL injoignable : réessayez plus tard. Rien n'a été envoyé.", { cause: e.message });
  }
  if (!present) {
    // Hypothèse de travail (6.2 c) : pas de transmission ; PDF par e-mail à titre transitoire + alerte Admin.
    throw new ErreurPeppol(422, 'C3', MESSAGES.C3, { canal: 'pdf', alerte: true });
  }
}

module.exports = {
  ErreurPeppol, MESSAGES, erreurDejaTransmise,
  c0Vendeur, c1Professionnel, c2NumeroEntreprise, c3Annuaire, c4Coherence,
  c5PasDeTransmissionActive, c6Droits,
};
