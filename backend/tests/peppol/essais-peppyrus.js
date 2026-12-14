'use strict';
/**
 * Essais du connecteur PEPPYRUS sans réseau : la plateforme est remplacée par un faux `fetch`
 * qui répond comme l'API décrite dans https://api.peppyrus.be/v1/openapi.json.
 * Lancer :  cd backend  puis  node --test tests/peppol/essais-peppyrus.js
 */
const test = require('node:test');
const assert = require('node:assert');
const { creerConnecteur, expediteurDuXml, racineUbl } = require('../../src/peppol/connecteur');

const XML = `<?xml version="1.0" encoding="UTF-8"?>
<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2" xmlns:cac="c" xmlns:cbc="b">
  <cbc:ID>F-2027-001</cbc:ID>
  <cac:AccountingSupplierParty><cac:Party><cbc:EndpointID schemeID="0208">0123456749</cbc:EndpointID></cac:Party></cac:AccountingSupplierParty>
  <cac:AccountingCustomerParty><cac:Party><cbc:EndpointID schemeID="0208">0876543270</cbc:EndpointID></cac:Party></cac:AccountingCustomerParty>
</Invoice>`;

const rep = (status, body) => ({ status, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) });
function fauxPeppyrus() {
  const appels = [];
  const fetch = async (url, o = {}) => {
    appels.push({ url, methode: o.method || 'GET', cle: o.headers['X-Api-Key'], corps: o.body && JSON.parse(o.body) });
    if (url.includes('/peppol/lookup')) return url.includes('0876543270') ? rep(200, { services: [] }) : rep(404, 'Not found');
    if (url.endsWith('/message') && o.method === 'POST') {
      const b = JSON.parse(o.body);
      return b.recipient === '0208:0000000097' ? rep(422, 'Recipient not registered') : rep(200, { id: 'm-1', folder: 'Outbox' });
    }
    if (url.endsWith('/message/m-1')) return rep(200, { id: 'm-1', folder: 'Failed' });
    if (url.endsWith('/message/m-2')) return rep(200, { id: 'm-2', folder: 'Sent' });
    if (url.endsWith('/report')) return rep(200, { validationRules: [{ id: 'BR-07', type: 'FATAL', message: 'Buyer name missing' }] });
    return rep(404, 'Not found');
  };
  return { appels, connecteur: creerConnecteur({ fournisseur: 'peppyrus', cle: 'CLE', fetch }) };
}

test('lit l\'expéditeur et le type de document dans le XML', () => {
  assert.strictEqual(expediteurDuXml(XML), '0208:0123456749');
  assert.strictEqual(racineUbl(XML), 'Invoice');
  assert.strictEqual(racineUbl('<CreditNote xmlns="x">'), 'CreditNote');
});

test('annuaire : 200 = inscrit, 404 = absent', async () => {
  const { connecteur } = fauxPeppyrus();
  assert.strictEqual(await connecteur.estDansAnnuaire('0208:0876543270'), true);
  assert.strictEqual(await connecteur.estDansAnnuaire('0208:0000000097'), false);
});

test('envoi : corps conforme à l\'API et clé dans X-Api-Key', async () => {
  const { connecteur, appels } = fauxPeppyrus();
  const r = await connecteur.envoyer({ xml: XML, destinataire: '0208:0876543270' });
  assert.deepStrictEqual([r.resultat, r.reference], ['recu', 'm-1']);
  const envoi = appels.find((a) => a.methode === 'POST');
  assert.strictEqual(envoi.cle, 'CLE');
  assert.strictEqual(envoi.corps.sender, '0208:0123456749');
  assert.match(envoi.corps.documentType, /Invoice-2::Invoice##.*billing:3\.0::2\.1$/);
  assert.strictEqual(Buffer.from(envoi.corps.fileContent, 'base64').toString(), XML);
});

test('refus 422 de Peppyrus = rejet métier avec son motif', async () => {
  const { connecteur } = fauxPeppyrus();
  const r = await connecteur.envoyer({ xml: XML, destinataire: '0208:0000000097' });
  assert.deepStrictEqual([r.resultat, r.motif], ['rejete', 'Recipient not registered']);
});

test('consultation : Sent = accepté, Failed = rejeté avec les règles FATAL', async () => {
  const { connecteur } = fauxPeppyrus();
  assert.strictEqual((await connecteur.consulter('m-2')).resultat, 'accepte');
  const r = await connecteur.consulter('m-1');
  assert.deepStrictEqual([r.resultat, r.motif], ['rejete', 'BR-07 Buyer name missing']);
});

test('sans clé API : erreur claire, rien n\'est envoyé', async () => {
  const c = creerConnecteur({ fournisseur: 'peppyrus', cle: '', fetch: async () => { throw new Error('ne doit pas être appelé'); } });
  await assert.rejects(() => c.envoyer({ xml: XML, destinataire: '0208:0876543270' }), /clé Peppyrus/);
});
