'use strict';
/**
 * Plateforme PEPPOL SIMULÉE, utilisée en attendant l'accès à la plateforme de test de l'enseignant.
 * Lancer (dans un terminal à part) :  cd backend  puis  npm run peppol:simu
 * Elle écoute sur http://localhost:4000 ; dans backend/.env :
 *     PEPPOL_API_URL=http://localhost:4000
 *     PEPPOL_API_KEY=cle-de-test
 * Le tableau de bord http://localhost:4000/ liste les documents reçus et leur statut.
 * Elle reproduit le contrat supposé du connecteur (voir connecteur.js) et applique un SOUS-ENSEMBLE
 * des règles EN 16931 / PEPPOL BIS Billing 3.0. Elle ne remplace pas le validateur officiel.
 *
 * Modes : 'normal' | 'lent' (l'ENVOI répond après `lenteurMs`) | 'erreur500' (tout répond 500)
 *         | 'erreur500_envoi' (seul l'envoi répond 500) | 'asynchrone' (l'envoi répond « reçu »).
 */
const http = require('node:http');
const crypto = require('node:crypto');

const CUSTOMIZATION = 'urn:cen.eu:en16931:2017#compliant#urn:fdc:peppol.eu:2017:poacc:billing:3.0';
const PROFILE = 'urn:fdc:peppol.eu:2017:poacc:billing:01:1.0';

// --- extraction très simple (le XML provient de notre générateur, structure connue)
const tout = (xml, tag) => [...xml.matchAll(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'g'))].map((m) => m[1]);
const un = (xml, tag) => tout(xml, tag)[0];
const attr = (xml, tag, a) => (xml.match(new RegExp(`<${tag}\\s[^>]*${a}="([^"]*)"`)) || [])[1];
const cts = (v) => Math.round(Number(v) * 100);

function valider(xml) {
  const e = [];
  const regle = (r, cond, msg) => { if (!cond) e.push({ regle: r, message: msg }); };

  regle('PEPPOL-EN16931-R004', un(xml, 'cbc:CustomizationID') === CUSTOMIZATION, 'CustomizationID BIS 3.0 attendu');
  regle('PEPPOL-EN16931-R001', un(xml, 'cbc:ProfileID') === PROFILE, 'ProfileID attendu');
  regle('BR-02', !!un(xml, 'cbc:ID'), 'Numéro de facture obligatoire');
  regle('BR-03', /^\d{4}-\d{2}-\d{2}$/.test(un(xml, 'cbc:IssueDate') || ''), "Date d'émission obligatoire");
  regle('BR-04', ['380', '381'].includes(un(xml, 'cbc:InvoiceTypeCode')), 'Type de document');
  regle('BR-05', un(xml, 'cbc:DocumentCurrencyCode') === 'EUR', 'Devise');
  regle('PEPPOL-EN16931-R003', !!(un(xml, 'cbc:BuyerReference') || un(xml, 'cac:OrderReference')), 'Référence acheteur ou commande obligatoire');

  const vendeur = un(xml, 'cac:AccountingSupplierParty') || '';
  const acheteur = un(xml, 'cac:AccountingCustomerParty') || '';
  regle('PEPPOL-EN16931-R020', !!un(vendeur, 'cbc:EndpointID') && !!attr(vendeur, 'cbc:EndpointID', 'schemeID'), 'EndpointID du vendeur');
  regle('PEPPOL-EN16931-R010', !!un(acheteur, 'cbc:EndpointID') && !!attr(acheteur, 'cbc:EndpointID', 'schemeID'), "EndpointID de l'acheteur");
  regle('BR-06', !!un(vendeur, 'cbc:RegistrationName'), 'Nom du vendeur');
  regle('BR-07', !!un(acheteur, 'cbc:RegistrationName'), "Nom de l'acheteur");
  regle('BR-09', !!un(vendeur, 'cbc:IdentificationCode'), 'Pays du vendeur');
  regle('BR-11', !!un(acheteur, 'cbc:IdentificationCode'), "Pays de l'acheteur");
  regle('BR-CO-09', /^[A-Z]{2}/.test(un(un(vendeur, 'cac:PartyTaxScheme') || '', 'cbc:CompanyID') || ''), 'N° TVA vendeur préfixé du pays');

  const lignes = tout(xml, 'cac:InvoiceLine');
  regle('BR-16', lignes.length > 0, 'Au moins une ligne');
  let somme = 0;
  const parTaux = new Map();
  lignes.forEach((l, i) => {
    regle('BR-21', !!un(l, 'cbc:ID'), `Ligne ${i + 1} : identifiant`);
    regle('BR-22', !!un(l, 'cbc:InvoicedQuantity'), `Ligne ${i + 1} : quantité`);
    regle('BR-25', !!(un(l, 'cbc:Name') || '').trim(), `Ligne ${i + 1} : nom de l'article obligatoire`);
    regle('BR-26', !!un(l, 'cbc:PriceAmount'), `Ligne ${i + 1} : prix`);
    const m = cts(un(l, 'cbc:LineExtensionAmount'));
    const taux = un(un(l, 'cac:ClassifiedTaxCategory') || '', 'cbc:Percent');
    somme += m;
    parTaux.set(Number(taux), (parTaux.get(Number(taux)) || 0) + m);
  });

  const total = un(xml, 'cac:LegalMonetaryTotal') || '';
  const lext = cts(un(total, 'cbc:LineExtensionAmount'));
  const excl = cts(un(total, 'cbc:TaxExclusiveAmount'));
  const incl = cts(un(total, 'cbc:TaxInclusiveAmount'));
  const tvaTot = cts(un(un(xml, 'cac:TaxTotal') || '', 'cbc:TaxAmount'));
  regle('BR-CO-10', somme === lext, 'Somme des lignes = total HT des lignes');
  regle('BR-CO-13', excl === lext, 'Total HT = total des lignes (sans remise globale)');
  regle('BR-CO-15', incl === excl + tvaTot, 'TTC = HT + TVA');

  const sous = tout(xml, 'cac:TaxSubtotal');
  regle('BR-CO-14', sous.reduce((s, x) => s + cts(un(x, 'cbc:TaxAmount')), 0) === tvaTot, 'TVA totale = somme des sous-totaux');
  for (const x of sous) {
    const t = Number(un(x, 'cbc:Percent'));
    const base = cts(un(x, 'cbc:TaxableAmount'));
    regle('BR-S-08', parTaux.get(t) === base, `Base du taux ${t} % = somme des lignes à ce taux`);
    // Le Schematron EN 16931 tolère un écart d'arrondi (± 1,00) ; on n'accepte ici qu'1 centime,
    // le cas d'une facture de solde dont la TVA = TVA du devis − TVA déjà facturée.
    regle('BR-S-09', Math.abs(Math.round(base * t / 100) - cts(un(x, 'cbc:TaxAmount'))) <= 1, `TVA du taux ${t} % = base × taux (± 1 centime)`);
  }
  regle('BR-S-08', sous.length === parTaux.size, 'Un sous-total par taux présent dans les lignes');

  const pm = un(xml, 'cbc:PaymentMeansCode');
  regle('BR-61', !['30', '58'].includes(pm) || !!un(un(xml, 'cac:PayeeFinancialAccount') || '', 'cbc:ID'), 'IBAN obligatoire pour un virement');
  regle('BR-CO-25', incl <= 0 || !!un(xml, 'cbc:DueDate') || !!un(xml, 'cac:PaymentTerms'), "Échéance ou conditions de paiement");
  return e;
}

function demarrerPlateforme({ port = 0, annuaire = ['0208:0876543270', '0208:0412345614'], cle = 'cle-de-test', hote = '127.0.0.1' } = {}) {
  const etat = {
    mode: 'normal', lenteurMs: 0, appels: [], documents: new Map(), parMessage: new Map(),
    annuaire: new Set(annuaire),
  };

  const serveur = http.createServer((req, res) => {
    let corps = '';
    req.on('data', (d) => { corps += d; });
    req.on('end', () => {
      const u = new URL(req.url, 'http://x');
      etat.appels.push({ methode: req.method, chemin: u.pathname + u.search, messageId: req.headers['x-message-id'], le: Date.now() });
      const repondre = (status, obj) => {
        if (res.writableEnded) return;
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(obj));
      };
      if (req.method === 'GET' && u.pathname === '/') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        const lignes = [...etat.documents.entries()].reverse().map(([ref, d]) =>
          `<tr><td>${ref}</td><td>${d.numero || ''}</td><td>${d.destinataire || ''}</td><td>${d.reponse.statut}</td><td>${(d.erreurs || []).map((x) => `${x.regle} ${x.message}`).join('<br>')}</td></tr>`).join('');
        return res.end(`<!doctype html><meta charset="utf-8"><title>Plateforme PEPPOL simulée</title>
<style>body{font-family:system-ui;margin:24px}table{border-collapse:collapse;width:100%}td,th{border:1px solid #ccc;padding:6px;text-align:left}</style>
<h1>Plateforme PEPPOL simulée</h1><p>Mode : <b>${etat.mode}</b> — annuaire : ${[...etat.annuaire].join(', ')}</p>
<p>Changer de mode : <a href="/mode/normal">normal</a> · <a href="/mode/erreur500">panne totale</a> · <a href="/mode/erreur500_envoi">panne à l'envoi</a> · <a href="/mode/lent">lente (35 s)</a> · <a href="/mode/asynchrone">réponse différée</a></p>
<table><tr><th>Référence</th><th>Facture</th><th>Destinataire</th><th>Statut</th><th>Erreurs</th></tr>${lignes || '<tr><td colspan=5>Aucun document reçu</td></tr>'}</table>`);
      }
      if (req.method === 'GET' && u.pathname.startsWith('/mode/')) {
        etat.mode = u.pathname.slice(6);
        if (etat.mode === 'lent') etat.lenteurMs = 35000;
        res.writeHead(302, { Location: '/' });
        return res.end();
      }
      if (req.headers.authorization !== `Bearer ${cle}`) return repondre(401, { erreur: 'non authentifié' });

      const traiter = () => {
        const estEnvoi = req.method === 'POST' && u.pathname === '/documents';
        if (etat.mode === 'erreur500' || (etat.mode === 'erreur500_envoi' && estEnvoi)) return repondre(500, { erreur: 'service indisponible' });

        if (req.method === 'GET' && u.pathname.startsWith('/annuaire/')) {
          const p = decodeURIComponent(u.pathname.slice('/annuaire/'.length));
          return etat.annuaire.has(p) ? repondre(200, { participant: p, inscrit: true }) : repondre(404, { participant: p, inscrit: false });
        }
        if (req.method === 'GET' && u.pathname === '/documents') {
          const ref = etat.parMessage.get(u.searchParams.get('message_id'));
          return ref ? repondre(200, etat.documents.get(ref).reponse) : repondre(404, { erreur: 'inconnu' });
        }
        if (req.method === 'GET' && u.pathname.startsWith('/documents/')) {
          const d = etat.documents.get(decodeURIComponent(u.pathname.slice('/documents/'.length)));
          if (!d) return repondre(404, { erreur: 'inconnu' });
          if (d.reponse.statut === 'recu') d.reponse = { ...d.reponse, statut: d.erreurs.length ? 'rejete' : 'accepte' };
          return repondre(200, d.reponse);
        }
        if (req.method === 'POST' && u.pathname === '/documents') {
          const idMsg = req.headers['x-message-id'];
          // Idempotence : même message déjà reçu → même réponse, aucun nouveau document.
          if (idMsg && etat.parMessage.has(idMsg)) return repondre(200, etat.documents.get(etat.parMessage.get(idMsg)).reponse);

          const erreurs = valider(corps);
          const dest = req.headers['x-recipient'];
          const endpointAcheteur = `${attr(un(corps, 'cac:AccountingCustomerParty') || '', 'cbc:EndpointID', 'schemeID')}:${un(un(corps, 'cac:AccountingCustomerParty') || '', 'cbc:EndpointID')}`;
          if (!etat.annuaire.has(dest)) erreurs.push({ regle: 'ANNUAIRE', message: `Destinataire ${dest} inconnu de l'annuaire` });
          if (dest !== endpointAcheteur) erreurs.push({ regle: 'ROUTAGE', message: 'Destinataire ≠ EndpointID acheteur' });

          const reference = `TST-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
          const reponse = etat.mode === 'asynchrone'
            ? { statut: 'recu', reference }
            : erreurs.length ? { statut: 'rejete', reference, erreurs } : { statut: 'accepte', reference };
          etat.documents.set(reference, { xml: corps, reponse, erreurs, numero: un(corps, 'cbc:ID'), destinataire: dest });
          if (idMsg) etat.parMessage.set(idMsg, reference);
          return repondre(200, reponse);
        }
        return repondre(404, { erreur: 'route inconnue' });
      };

      if (etat.mode === 'lent' && req.method === 'POST') setTimeout(traiter, etat.lenteurMs);
      else traiter();
    });
  });

  return new Promise((ok) => {
    serveur.listen(port, hote, () => {
      ok({ url: `http://127.0.0.1:${serveur.address().port}`, cle, etat, fermer: () => new Promise((f) => { serveur.closeAllConnections?.(); serveur.close(f); }), valider });
    });
  });
}

module.exports = { demarrerPlateforme, valider };

if (require.main === module) {
  require('dotenv').config();
  const port = Number(process.env.PEPPOL_SIMU_PORT || 4000);
  demarrerPlateforme({ port, cle: process.env.PEPPOL_API_KEY || 'cle-de-test', hote: 'localhost' }).then((p) => {
    console.log(`Plateforme PEPPOL simulée prête : ${p.url}  (tableau de bord : http://localhost:${port}/)`);
  });
}
