'use strict';
/**
 * Service de transmission PEPPOL.
 *
 * Envoi en deux temps (TC-10) :
 *   1. transaction COURTE : contrôles, puis enregistrement de la transmission « en_attente », COMMIT ;
 *   2. ensuite seulement, appel à la plateforme, puis mise à jour du statut.
 * Deux demandes simultanées : la seconde bute sur l'index unique partiel ux_transmission_active
 * (erreur PostgreSQL 23505) → 422. Un seul appel part vers la plateforme.
 */
const crypto = require('node:crypto');
const { lireFacture, lireVendeur, lireXmlArchive } = require('./lecture');
const { genererUbl } = require('./ubl');
const { ErreurConnecteur } = require('./connecteur');
const {
  ErreurPeppol, erreurDejaTransmise,
  c0Vendeur, c1Professionnel, c2NumeroEntreprise, c3Annuaire, c4Coherence, c5PasDeTransmissionActive, c6Droits,
} = require('./controles');
const { bceValide, tvaBelgeValide, ibanValide, normaliserBce } = require('./identifiants');
const { peut } = require('../permissions/matrice');

const MOTIF_DELAI = 'réponse non reçue';

// Droits : uniquement la matrice du projet (permissions/matrice.js), jamais une liste en dur.
const droit = (utilisateur, ressource, action) => Boolean(utilisateur && peut(utilisateur.role, ressource, action));
const idUtil = (u) => (u ? (u.id_utilisateur ?? u.id ?? null) : null);

const AVERTISSEMENT_LIGNES_DEVIS =
  'Cette facture n’a pas encore de lignes de facture : les lignes du devis d’origine ont été reprises (TC-12 à corriger à la conversion).';

function creerServicePeppol({ pool, connecteur }) {

  async function enTransaction(fn) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const r = await fn(client);
      await client.query('COMMIT');
      return r;
    } catch (e) {
      await client.query('ROLLBACK').catch(() => {});
      throw e;
    } finally {
      client.release();
    }
  }

  // L'archive est prioritaire, aussi pour PEPPOL
  async function xmlFige(idFacture) {
    try {
      return await lireXmlArchive(pool, idFacture);
    } catch (e) {
      if (e.archiveAlteree) throw new ErreurPeppol(409, 'archive', e.message);
      throw e;
    }
  }

  async function majStatut(id, champs) {
    const cles = Object.keys(champs);
    const set = cles.map((c, i) => `${c} = $${i + 2}`).join(', ');
    const { rows } = await pool.query(
      `UPDATE transmission_peppol SET ${set} WHERE id_transmission = $1 RETURNING *`,
      [id, ...cles.map((c) => champs[c])],
    );
    return rows[0];
  }

  /** Dernière transmission close en échec (rejete / erreur), candidate à un renvoi. */
  async function derniereEnEchec(idFacture) {
    const { rows } = await pool.query(
      `SELECT * FROM transmission_peppol
        WHERE id_facture = $1 AND statut IN ('rejete', 'erreur')
        ORDER BY maj_le DESC LIMIT 1`,
      [idFacture],
    );
    return rows[0] || null;
  }

  /** Applique la réponse normalisée de la plateforme à la transmission. */
  async function appliquerReponse(t, rep) {
    const brut = JSON.stringify(rep.brut ?? null);
    // trace « envoye » d'abord : la plateforme a bien reçu le document
    let maj = await majStatut(t.id_transmission, {
      statut: 'envoye', reference_plateforme: rep.reference, envoye_le: new Date().toISOString(), reponse_brute: brut, motif: null,
    });
    if (rep.resultat === 'accepte') {
      maj = await majStatut(t.id_transmission, { statut: 'accepte' });
    } else if (rep.resultat === 'rejete') {
      maj = await majStatut(t.id_transmission, { statut: 'rejete', motif: rep.motif || 'rejet sans motif' });
    }
    return maj;
  }

  // ------------------------------------------------------------------ envoi
  /**
   * @param {object} p
   * @param {number} p.idFacture
   * @param {{id:number, role:string}} p.utilisateur
   * @param {boolean} [p.verificationFaite]  l'Admin confirme avoir vérifié sur la plateforme (après délai dépassé)
   * @returns {Promise<{http:number, transmission:object, message:string}>}
   */
  async function envoyerFacture({ idFacture, utilisateur, verificationFaite = false }) {
    c6Droits(droit(utilisateur, 'peppol', 'C'));                // C6
    const vendeur = await lireVendeur(pool);
    c0Vendeur(vendeur);                                          // C0
    const doc = await lireFacture(pool, idFacture);
    if (!doc) throw new ErreurPeppol(404, 'introuvable', 'Facture introuvable.');
    c1Professionnel(doc.client);                                 // C1
    c2NumeroEntreprise(doc.client);                              // C2
    c4Coherence(doc);                                            // C4
    await c5PasDeTransmissionActive(pool, idFacture);            // C5 (message clair ; la vraie barrière est l'index)

    // Renvoi après un délai dépassé : la plateforme a peut-être reçu la facture.
    const precedente = await derniereEnEchec(idFacture);
    if (precedente && precedente.statut === 'erreur' && precedente.motif?.startsWith(MOTIF_DELAI)) {
      let trouve = null;
      try { trouve = await connecteur.rechercherParMessage(precedente.id_message); } catch { trouve = undefined; }
      if (trouve) {
        const maj = await enTransaction(async (db) => {
          const { rows } = await db.query(
            `UPDATE transmission_peppol SET statut = 'en_attente', motif = NULL
              WHERE id_transmission = $1 AND statut = 'erreur' RETURNING *`, [precedente.id_transmission]);
          if (!rows.length) throw new ErreurPeppol(422, 'C5', 'Un envoi de cette facture est déjà en cours.');
          return rows[0];
        });
        const t = await appliquerReponse(maj, trouve);
        return { http: 200, transmission: t, message: 'La plateforme avait bien reçu la facture : rien n’a été renvoyé.' };
      }
      if (trouve === undefined && !verificationFaite) {
        throw new ErreurPeppol(422, 'verification',
          "Le précédent envoi est resté sans réponse et la plateforme ne permet pas de savoir s'il a été reçu. Vérifiez sur la plateforme, puis confirmez le renvoi.");
      }
    }

    await c3Annuaire(connecteur, doc.client);                    // C3 (appel réseau, en dernier)

    const xml = (await xmlFige(idFacture)) ?? genererUbl(doc, vendeur);
    const sha = crypto.createHash('sha256').update(xml).digest('hex');
    const destinataire = `0208:${doc.client.numeroEntreprise}`;

    // ---- Temps 1 : transaction courte
    let t;
    try {
      t = await enTransaction(async (db) => {
        if (precedente) {
          // Renvoi : même ligne, nb_tentatives + 1. Après un rejet, nouveau message ; après une erreur, même message (idempotence).
          const { rows } = await db.query(
            `UPDATE transmission_peppol
                SET statut = 'en_attente', motif = NULL, nb_tentatives = nb_tentatives + 1,
                    xml_envoye = $2, xml_sha256 = $3, demande_par = $4, reponse_brute = NULL,
                    reference_plateforme = NULL,
                    id_message = CASE WHEN statut = 'rejete' THEN gen_random_uuid() ELSE id_message END
              WHERE id_transmission = $1 AND statut IN ('rejete', 'erreur')
              RETURNING *`,
            [precedente.id_transmission, xml, sha, idUtil(utilisateur)],
          );
          if (rows.length) return rows[0];
          // la ligne a changé entre-temps (renvoi concurrent) : l'index tranchera
        }
        const { rows } = await db.query(
          `INSERT INTO transmission_peppol (id_facture, destinataire, xml_envoye, xml_sha256, demande_par)
           VALUES ($1, $2, $3, $4, $5) RETURNING *`,
          [idFacture, destinataire, xml, sha, idUtil(utilisateur)],
        );
        return rows[0];
      });
    } catch (e) {
      if (e.code === '23505') {
        const { rows } = await pool.query(
          `SELECT * FROM transmission_peppol WHERE id_facture = $1 AND statut IN ('en_attente','envoye','accepte')`, [idFacture]);
        throw rows[0] ? erreurDejaTransmise(rows[0]) : new ErreurPeppol(422, 'C5', 'Un envoi de cette facture est déjà en cours.');
      }
      throw e;
    }

    // ---- Temps 2 : appel à la plateforme, hors transaction
    try {
      const rep = await connecteur.envoyer({ xml, idMessage: t.id_message, destinataire });
      t = await appliquerReponse(t, rep);
    } catch (e) {
      if (!(e instanceof ErreurConnecteur)) throw e;
      const motif = e.type === 'timeout' ? `${MOTIF_DELAI} (${e.message})` : e.message;
      t = await majStatut(t.id_transmission, { statut: 'erreur', motif, reponse_brute: JSON.stringify(e.brut ?? null) });
      return { http: e.type === 'timeout' ? 504 : 502, transmission: t, message: messageErreur(e) };
    }

    const messages = {
      accepte: `Transmise le ${new Date(t.envoye_le).toLocaleString('fr-BE', { timeZone: 'Europe/Brussels' })} (référence ${t.reference_plateforme}).`,
      envoye: `Envoyée, en attente de la réponse de la plateforme (référence ${t.reference_plateforme}).`,
      rejete: `Rejetée par la plateforme : ${t.motif}. Corrigez puis renvoyez.`,
    };
    const http = { accepte: 200, envoye: 202, rejete: 422 }[t.statut];
    return { http, transmission: t, message: messages[t.statut],
      avertissement: doc.sourceLignes === 'devis' ? AVERTISSEMENT_LIGNES_DEVIS : undefined };
  }

  function messageErreur(e) {
    if (e.type === 'timeout') return "La plateforme n'a pas répondu à temps. La facture a peut-être été reçue : vérifiez avant de la renvoyer.";
    return 'La plateforme PEPPOL est indisponible. Rien n’est perdu : vous pourrez renvoyer la facture plus tard.';
  }

  // ------------------------------------------------------- consultation statut
  async function actualiserStatut({ idTransmission, utilisateur }) {
    c6Droits(droit(utilisateur, 'peppol', 'L'));
    const { rows } = await pool.query('SELECT * FROM transmission_peppol WHERE id_transmission = $1', [idTransmission]);
    const t = rows[0];
    if (!t) throw new ErreurPeppol(404, 'introuvable', 'Transmission introuvable.');
    if (t.statut !== 'envoye' || !t.reference_plateforme) return t;
    const rep = await connecteur.consulter(t.reference_plateforme);
    if (!rep || rep.resultat === 'recu') return t;
    if (rep.resultat === 'accepte') return majStatut(t.id_transmission, { statut: 'accepte', reponse_brute: JSON.stringify(rep.brut) });
    return majStatut(t.id_transmission, { statut: 'rejete', motif: rep.motif || 'rejet sans motif', reponse_brute: JSON.stringify(rep.brut) });
  }

  // ---------------------------------------------------- XML (aperçu / preuve)
  async function xmlFacture({ idFacture, utilisateur }) {
    c6Droits(droit(utilisateur, 'peppol', 'L'));
    const vendeur = await lireVendeur(pool);
    c0Vendeur(vendeur);
    const doc = await lireFacture(pool, idFacture);
    if (!doc) throw new ErreurPeppol(404, 'introuvable', 'Facture introuvable.');
    c1Professionnel(doc.client);
    c2NumeroEntreprise(doc.client);
    c4Coherence(doc);
    return (await xmlFige(idFacture)) ?? genererUbl(doc, vendeur);
  }

  // ------------------------------------------------- table des transmissions
  async function listerTransmissions({ utilisateur, statut, idFacture }) {
    c6Droits(droit(utilisateur, 'peppol', 'L'));
    const cond = [];
    const val = [];
    if (statut) { val.push(statut); cond.push(`t.statut = $${val.length}`); }
    if (idFacture) { val.push(idFacture); cond.push(`t.id_facture = $${val.length}`); }
    const { rows } = await pool.query(
      `SELECT t.id_transmission, t.id_facture, f.numero_facture, c.nom AS client, t.destinataire,
              t.statut, t.reference_plateforme, t.motif, t.nb_tentatives, t.cree_le, t.envoye_le, t.maj_le
         FROM transmission_peppol t
         JOIN facture f ON f.id_facture = t.id_facture
         JOIN client  c ON c.id_client  = f.id_client
        ${cond.length ? 'WHERE ' + cond.join(' AND ') : ''}
        ORDER BY t.maj_le DESC`, val);
    return rows;
  }

  async function historique({ idTransmission, utilisateur }) {
    c6Droits(droit(utilisateur, 'peppol', 'L'));
    const { rows } = await pool.query(
      `SELECT tentative, ancien_statut, nouveau_statut, detail, le
         FROM transmission_peppol_evenement WHERE id_transmission = $1 ORDER BY id_evenement`, [idTransmission]);
    return rows;
  }

  // -------------------------------------------------- statut d'une facture (écran)
  async function statutFacture({ idFacture, utilisateur }) {
    c6Droits(droit(utilisateur, 'peppol', 'L'));
    const { rows } = await pool.query(
      `SELECT id_transmission, statut, reference_plateforme, motif, nb_tentatives, envoye_le, maj_le
         FROM transmission_peppol WHERE id_facture = $1 ORDER BY maj_le DESC LIMIT 1`, [idFacture]);
    return rows[0] || null;
  }

  // -------------------------------------------------- paramètres du vendeur (table societe)
  // Droits : ressource « entreprise » de la matrice (lecture : L ; modification : M).
  async function lireParametresVendeur({ utilisateur }) {
    c6Droits(droit(utilisateur, 'entreprise', 'L'));
    return lireVendeur(pool);
  }

  async function modifierParametresVendeur({ utilisateur, donnees }) {
    c6Droits(droit(utilisateur, 'entreprise', 'M'));
    const champs = ['nom', 'numero_entreprise', 'numero_tva', 'rue', 'code_postal', 'ville', 'pays', 'iban', 'bic', 'email', 'delai_paiement_j'];
    const actuel = (await lireVendeur(pool)) || {};
    const v = { ...actuel };
    if (donnees.raison_sociale !== undefined && donnees.nom === undefined) donnees = { ...donnees, nom: donnees.raison_sociale };
    for (const c of champs) if (donnees[c] !== undefined) v[c] = donnees[c];
    if (v.numero_entreprise) v.numero_entreprise = normaliserBce(v.numero_entreprise);
    if (v.numero_tva) v.numero_tva = String(v.numero_tva).replace(/[\s.\-]/g, '').toUpperCase();
    if (v.iban) v.iban = String(v.iban).replace(/\s/g, '').toUpperCase();
    if (v.pays) v.pays = String(v.pays).trim().toUpperCase().slice(0, 2);

    const erreurs = [];
    if (!bceValide(v.numero_entreprise)) erreurs.push("numero_entreprise : clé de contrôle invalide");
    if (!tvaBelgeValide(v.numero_tva)) erreurs.push('numero_tva : format BE + 10 chiffres attendu');
    if (v.numero_tva && v.numero_entreprise && v.numero_tva.slice(2) !== v.numero_entreprise) erreurs.push("numero_tva : ne correspond pas au numéro d'entreprise");
    if (!ibanValide(v.iban)) erreurs.push('iban : clé de contrôle invalide');
    for (const c of ['nom', 'rue', 'code_postal', 'ville', 'pays']) if (!v[c] || !String(v[c]).trim()) erreurs.push(`${c} : obligatoire`);
    if (erreurs.length) throw new ErreurPeppol(422, 'C0', 'Paramètres du vendeur invalides.', { details: erreurs });

    const val = champs.map((c) => v[c] ?? null);
    // Modification + journal d'audit dans la même transaction (livrable 3, A.1.1 ; EF-TRA-001)
    const modifies = champs.filter((c) => String(actuel[c] ?? '') !== String(v[c] ?? ''));
    const rows = await enTransaction(async (db) => {
      let r;
      if (actuel.id_societe) {
        ({ rows: r } = await db.query(
          `UPDATE societe SET ${champs.map((c, i) => `${c} = $${i + 1}`).join(', ')},
                  modifie_le = now(), modifie_par = $${champs.length + 1}
            WHERE id_societe = $${champs.length + 2} RETURNING *`,
          [...val, idUtil(utilisateur), actuel.id_societe]));
      } else {
        ({ rows: r } = await db.query(
          `INSERT INTO societe (${champs.join(', ')}, modifie_le, modifie_par)
           VALUES (${champs.map((_, i) => `$${i + 1}`).join(', ')}, now(), $${champs.length + 1}) RETURNING *`,
          [...val, idUtil(utilisateur)]));
      }
      if (modifies.length) {
        await db.query(
          `INSERT INTO journal_audit (id_utilisateur, action, entite, id_entite, ancienne_valeur, nouvelle_valeur)
           VALUES ($1, 'modification_fiche_entreprise', 'societe', $2, $3, $4)`,
          [idUtil(utilisateur), r[0].id_societe,
            JSON.stringify(Object.fromEntries(modifies.map((c) => [c, actuel[c] ?? null]))),
            JSON.stringify(Object.fromEntries(modifies.map((c) => [c, v[c] ?? null])))]);
      }
      return r;
    });
    return { ...rows[0], raison_sociale: rows[0].nom };
  }

  return {
    envoyerFacture, actualiserStatut, xmlFacture, listerTransmissions, historique, statutFacture,
    lireParametresVendeur, modifierParametresVendeur,
  };
}

module.exports = { creerServicePeppol, MOTIF_DELAI };
