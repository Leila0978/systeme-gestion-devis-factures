/**
 * Contrôleur PEPPOL — Étape 5.
 * Remplace l'ancien envoi simulé « toujours réussi » (gardé dans sauvegarde-avant-etape5/).
 * Toute la logique est dans backend/src/peppol/ : ce fichier ne fait que traduire
 * les réponses du service en HTTP, au format habituel du projet { success, message, data }.
 */
const pool = require('../peppol/db');
const { creerConnecteur } = require('../peppol/connecteur');
const { creerServicePeppol } = require('../peppol/transmission.service');
const { ErreurPeppol } = require('../peppol/controles');

/** Enveloppe commune : ErreurPeppol → réponse claire ; autre erreur → 500. */
const h = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (e) {
    if (e instanceof ErreurPeppol) {
      const corps = { success: false, code: e.code, message: e.message };
      if (e.status !== 403) {
        for (const k of ['details', 'canal', 'alerte', 'transmission']) if (e[k] !== undefined) corps[k] = e[k];
      }
      return res.status(e.status).json(corps);
    }
    console.error('[PEPPOL]', e);
    return res.status(500).json({ success: false, message: 'Erreur interne lors du traitement PEPPOL.' });
  }
};

const id = (v) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw new ErreurPeppol(400, 'parametre', 'Identifiant invalide.');
  return n;
};

/** Ni le XML ni la réponse brute dans les réponses (ils restent en base, comme preuve). */
const resume = (t) => {
  if (!t) return t;
  const { xml_envoye, reponse_brute, ...reste } = t;
  return reste;
};

/** Construit les gestionnaires de route pour un service donné (les essais en créent d'autres). */
function creerControleurPeppol(service) {
  return {
    // POST /api/peppol/facture/:id/send     corps optionnel : { verificationFaite: true }
    sendPeppol: h(async (req, res) => {
      const r = await service.envoyerFacture({
        idFacture: id(req.params.id), utilisateur: req.user, verificationFaite: req.body?.verificationFaite === true,
      });
      res.status(r.http).json({
        success: r.http < 300, message: r.message, avertissement: r.avertissement, data: resume(r.transmission),
      });
    }),

    // GET /api/peppol/facture/:id/xml
    generatePeppolXML: h(async (req, res) => {
      const xml = await service.xmlFacture({ idFacture: id(req.params.id), utilisateur: req.user });
      const numero = (xml.match(/<cbc:ID>([^<]+)<\/cbc:ID>/) || [])[1] || req.params.id;
      res.set('Content-Type', 'application/xml');
      res.set('Content-Disposition', `attachment; filename="PEPPOL_${numero}.xml"`);
      res.send(xml);
    }),

    // GET /api/peppol/facture/:id/status   (écran « Factures »)
    getPeppolStatus: h(async (req, res) => {
      const t = await service.statutFacture({ idFacture: id(req.params.id), utilisateur: req.user });
      res.json({
        success: true,
        data: { sent: Boolean(t && ['envoye', 'accepte'].includes(t.statut)), statut: t ? t.statut : null, transmission: t },
      });
    }),

    // GET /api/peppol/transmissions?statut=&facture=   (table des transmissions)
    listerTransmissions: h(async (req, res) => {
      const data = await service.listerTransmissions({
        utilisateur: req.user, statut: req.query.statut, idFacture: req.query.facture ? id(req.query.facture) : undefined,
      });
      res.json({ success: true, data });
    }),

    // GET /api/peppol/transmissions/:id/historique
    historique: h(async (req, res) => {
      res.json({ success: true, data: await service.historique({ idTransmission: id(req.params.id), utilisateur: req.user }) });
    }),

    // POST /api/peppol/transmissions/:id/actualiser   (consulte la plateforme par la référence)
    actualiser: h(async (req, res) => {
      const t = await service.actualiserStatut({ idTransmission: id(req.params.id), utilisateur: req.user });
      res.json({ success: true, data: resume(t) });
    }),

    // GET /api/peppol/vendeur
    lireVendeur: h(async (req, res) => {
      res.json({ success: true, data: await service.lireParametresVendeur({ utilisateur: req.user }) });
    }),

    // PUT /api/peppol/vendeur
    modifierVendeur: h(async (req, res) => {
      const data = await service.modifierParametresVendeur({ utilisateur: req.user, donnees: req.body || {} });
      res.json({ success: true, message: 'Paramètres du vendeur enregistrés.', data });
    }),
  };
}

module.exports = creerControleurPeppol(creerServicePeppol({ pool, connecteur: creerConnecteur() }));
module.exports.creerControleurPeppol = creerControleurPeppol;
