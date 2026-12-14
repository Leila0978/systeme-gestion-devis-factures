'use strict';
/**
 * Essais de l'intégration PEPPOL (étape 5) — base de TEST séparée + plateforme PEPPOL simulée.
 *   cd backend   puis   npm run test:peppol
 * (fichier volontairement non nommé *.test.js : il utilise node:test, pas Jest)
 * La base de test (PEPPOL_TEST_DB, par défaut omc_peppol_test) est créée si besoin, puis
 * VIDÉE et rechargée à chaque série : schema.sql + b1_roles_comptable.sql + etape5_peppol.sql
 * + tests/peppol/jeu_reference_peppol.sql. La base de l'application (omc_db) n'est jamais touchée.
 * Les preuves sont écrites dans tests/peppol/resultats/.
 */
require('dotenv').config();
const BASE_TEST = process.env.PEPPOL_TEST_DB || 'omc_peppol_test';
if (BASE_TEST === (process.env.DB_NAME || 'omc_db') || !/test/i.test(BASE_TEST)) {
  throw new Error(`Refus : la base d'essai « ${BASE_TEST} » doit être une base de test distincte de la base de l'application.`);
}
process.env.DB_NAME = BASE_TEST; // avant tout require qui ouvre le pool

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const pool = require('../../src/peppol/db');
const { demarrerPlateforme } = require('../../src/peppol/plateforme-simulee');
const { creerConnecteur } = require('../../src/peppol/connecteur');
const { creerServicePeppol } = require('../../src/peppol/transmission.service');
const { creerControleurPeppol } = require('../../src/controllers/peppol.controller');
const { lireFacture } = require('../../src/peppol/lecture');

const RACINE = path.join(__dirname, '..', '..', '..');
const SORTIE = path.join(__dirname, 'resultats');

// Comptes créés par schema.sql (admin, client) et b1_roles_comptable.sql (super-admin, comptable)
const ADMIN = { id_utilisateur: 1, role: 'admin' };
const CLIENT = { id_utilisateur: 2, role: 'client' };
const SUPERADMIN = { id_utilisateur: 3, role: 'super_admin' };
const COMPTABLE = { id_utilisateur: 4, role: 'comptable' };

let plateforme; let ctrl;
const journal = [];

// ---------------------------------------------------------------- outils
function psql() {
  const candidats = [process.env.PSQL, '/Library/PostgreSQL/16/bin/psql', '/opt/homebrew/bin/psql', '/usr/local/bin/psql', 'psql'];
  for (const c of candidats.filter(Boolean)) {
    try { execFileSync(c, ['--version'], { stdio: 'ignore' }); return c; } catch { /* suivant */ }
  }
  throw new Error('psql introuvable : indiquez son chemin dans la variable PSQL.');
}

function remiseAZero() {
  const bin = psql();
  const env = { ...process.env, PGPASSWORD: process.env.DB_PASSWORD || '' };
  const base = ['-h', process.env.DB_HOST || 'localhost', '-p', String(process.env.DB_PORT || 5432), '-U', process.env.DB_USER || 'postgres', '-v', 'ON_ERROR_STOP=1', '-q'];
  const existe = execFileSync(bin, [...base, '-d', 'postgres', '-tAc', `SELECT 1 FROM pg_database WHERE datname = '${BASE_TEST}'`], { env }).toString().trim();
  if (!existe) execFileSync(bin, [...base, '-d', 'postgres', '-c', `CREATE DATABASE ${BASE_TEST}`], { env });
  execFileSync(bin, [...base, '-d', BASE_TEST, '-c', 'DROP SCHEMA public CASCADE; CREATE SCHEMA public;'], { env, stdio: ['ignore', 'ignore', 'pipe'] });
  for (const f of ['database/schema.sql', 'database/migrations/b1_roles_comptable.sql', 'database/migrations/etape5_peppol.sql',
    'database/migrations/etape5_peppol.sql', 'backend/tests/peppol/jeu_reference_peppol.sql']) {
    execFileSync(bin, [...base, '-d', BASE_TEST, '-f', path.join(RACINE, f)], { env, stdio: ['ignore', 'ignore', 'pipe'] });
  }
}

/** Appelle un handler Express avec une requête simulée ; renvoie { status, corps, type, ms }. */
async function appeler(handler, { user, params = {}, body, query = {} } = {}) {
  const t0 = Date.now();
  return new Promise((ok) => {
    const res = {
      statusCode: 200, _type: 'application/json', _h: {},
      status(c) { this.statusCode = c; return this; },
      set(k, v) { this._h[k] = v; return this; },
      json(o) { ok({ status: this.statusCode, corps: o, type: 'json', ms: Date.now() - t0 }); },
      send(s) { ok({ status: this.statusCode, corps: s, type: this._h['Content-Type'] || this._type, ms: Date.now() - t0 }); },
    };
    handler({ user, params, body, query }, res);
  });
}

const envoyer = (id, user = ADMIN, body) => appeler(ctrl.sendPeppol, { user, params: { id: String(id) }, body });
const xmlDe = (id, user = ADMIN) => appeler(ctrl.generatePeppolXML, { user, params: { id: String(id) } });

async function transmissions(idFacture) {
  return (await pool.query('SELECT * FROM transmission_peppol WHERE id_facture = $1 ORDER BY id_transmission', [idFacture])).rows;
}
async function evenements(idTransmission) {
  return (await pool.query(
    'SELECT tentative, ancien_statut, nouveau_statut, detail FROM transmission_peppol_evenement WHERE id_transmission = $1 ORDER BY id_evenement',
    [idTransmission])).rows;
}
const postsPour = (numero) => [...plateforme.etat.documents.values()].filter((d) => d.numero === numero);
const nbAppels = (filtre = () => true) => plateforme.etat.appels.filter(filtre).length;

function noter(e) {
  journal.push({ ...e, le: new Date().toISOString() });
}

function nouveauService(options = {}) {
  const connecteur = creerConnecteur({ url: options.url ?? plateforme.url, cle: plateforme.cle, delaiMs: options.delaiMs ?? 30000 });
  ctrl = creerControleurPeppol(creerServicePeppol({ pool, connecteur }));
}

// ---------------------------------------------------------------- cycle de vie
test.before(async () => {
  remiseAZero();
  plateforme = await demarrerPlateforme();
  nouveauService();
  fs.mkdirSync(path.join(SORTIE, 'xml'), { recursive: true });
});

test.after(async () => {
  fs.writeFileSync(path.join(SORTIE, 'essais.json'), JSON.stringify(journal, null, 2));
  const tp = (await pool.query(`SELECT t.id_transmission, f.numero_facture, t.statut, t.reference_plateforme,
      t.nb_tentatives, left(coalesce(t.motif,''), 90) AS motif FROM transmission_peppol t
      JOIN facture f USING (id_facture) ORDER BY t.id_transmission`)).rows;
  fs.writeFileSync(path.join(SORTIE, 'table_transmissions_finale.json'), JSON.stringify(tp, null, 2));
  fs.writeFileSync(path.join(SORTIE, 'appels_plateforme.json'), JSON.stringify(plateforme.etat.appels, null, 2));
  await pool.end();
  await plateforme.fermer();
});

// ================================================================= CONTRÔLES
test('E01 · CA-07 / C1 — facture d’un particulier refusée, PDF reste le canal', async () => {
  const avant = nbAppels();
  const r = await envoyer(3);
  assert.equal(r.status, 422);
  assert.equal(r.corps.code, 'C1');
  assert.equal(r.corps.canal, 'pdf');
  assert.equal((await transmissions(3)).length, 0);
  assert.equal(nbAppels(), avant, 'aucun appel à la plateforme');
  noter({ id: 'E01', critere: 'CA-07', controle: 'C1', facture: 'FACT-2026-0003 (Jean Dupont, particulier)',
    attendu: 'Refus, PDF reste le canal, aucune transmission', obtenu: `${r.status} — « ${r.corps.message} »`, resultat: 'Réussit',
    preuve: { reponse: r.corps, transmissions: 0, appels_plateforme: 0 } });
});

test('E02 · SC-4 2b / C2 — n° d’entreprise à mauvaise clé refusé', async () => {
  const r = await envoyer(4);
  assert.equal(r.status, 422);
  assert.equal(r.corps.code, 'C2');
  assert.equal((await transmissions(4)).length, 0);
  noter({ id: 'E02', critere: 'SC-4 exception 2b', controle: 'C2', facture: 'FACT-2026-0004 (n° 0876543271)',
    attendu: 'Refus, message C2, rien n’est envoyé', obtenu: `${r.status} — « ${r.corps.message} »`, resultat: 'Réussit',
    preuve: { reponse: r.corps } });
});

test('E03 · C3 — professionnel absent de l’annuaire PEPPOL', async () => {
  const avantPost = nbAppels((a) => a.methode === 'POST');
  const r = await envoyer(5);
  assert.equal(r.status, 422);
  assert.equal(r.corps.code, 'C3');
  assert.equal(r.corps.alerte, true);
  assert.equal((await transmissions(5)).length, 0);
  assert.equal(nbAppels((a) => a.methode === 'POST'), avantPost, 'aucun document envoyé');
  const consulte = plateforme.etat.appels.some((a) => a.chemin === '/annuaire/0208%3A0765432146');
  assert.ok(consulte, 'l’annuaire a bien été interrogé');
  noter({ id: 'E03', critere: 'Hypothèse 6.2 c', controle: 'C3', facture: 'FACT-2026-0005 (Hors Annuaire SPRL)',
    attendu: 'Pas de transmission ; canal PDF transitoire ; alerte Admin', obtenu: `${r.status} — « ${r.corps.message} » (alerte, canal pdf)`, resultat: 'Réussit',
    preuve: { reponse: r.corps, appel_annuaire: 'GET /annuaire/0208:0765432146 → 404' } });
});

test('E04 · C4 — montants incohérents et facture vide refusés', async () => {
  const r6 = await envoyer(6);
  const r7 = await envoyer(7);
  assert.equal(r6.status, 422); assert.equal(r6.corps.code, 'C4');
  assert.ok(r6.corps.details.includes('HT + TVA ≠ TTC'));
  assert.equal(r7.status, 422); assert.equal(r7.corps.code, 'C4');
  assert.ok(r7.corps.details.includes('aucune ligne'));
  noter({ id: 'E04', critere: 'Tableau 6.7', controle: 'C4', facture: 'FACT-2026-0006 (TTC 1,00 €) et FACT-2026-0007 (vide)',
    attendu: 'Refus « Facture vide ou montants incohérents »', obtenu: `${r6.status} [${r6.corps.details.join(' ; ')}] / ${r7.status} [${r7.corps.details.join(' ; ')}]`, resultat: 'Réussit',
    preuve: { f6: r6.corps, f7: r7.corps } });
});

test('E05 · CA-15 / C6 — un client qui appelle directement l’API reçoit 403', async () => {
  const avant = nbAppels();
  const s = await envoyer(1, CLIENT);
  const x = await xmlDe(1, CLIENT);
  assert.equal(s.status, 403); assert.equal(x.status, 403);
  assert.deepEqual(Object.keys(s.corps).sort(), ['code', 'message', 'success'], '403 sans détail');
  assert.equal(nbAppels(), avant);
  assert.equal((await transmissions(1)).length, 0);
  noter({ id: 'E05', critere: 'CA-15', controle: 'C6', facture: 'FACT-2026-0001',
    attendu: '403 sur POST …/send et GET …/xml', obtenu: `send ${s.status}, xml ${x.status}, corps ${JSON.stringify(s.corps)}`, resultat: 'Réussit',
    preuve: { send: s.corps, xml: x.corps } });
});

test('E06 · CA-16 — le Comptable voit les statuts ; il n’envoie que si la matrice l’autorise', async () => {
  const l = await appeler(ctrl.listerTransmissions, { user: COMPTABLE });
  assert.equal(l.status, 200);
  const s = await envoyer(1, COMPTABLE);
  assert.equal(s.status, 403);
  noter({ id: 'E06', critere: 'CA-16', controle: 'C6', facture: '—',
    attendu: 'Lecture autorisée ; envoi selon la partie 5', obtenu: `liste ${l.status} ; envoi ${s.status} (matrice : comptable « L » pour peppol)`, resultat: 'Réussit',
    remarque: 'Droits lus dans permissions/matrice.js (peppol : super-admin et admin « CL », comptable « L »). Changer une ligne de la matrice suffit si la partie 5 évolue.',
    preuve: { liste: l.corps, envoi: s.corps } });
});

// ================================================================= VENDEUR ET XML
test('E07 · CA-09 — paramètres vendeur modifiés → nouvelles valeurs dans le XML, sans toucher au code', async () => {
  const mauvais = await appeler(ctrl.modifierVendeur, { user: SUPERADMIN, body: { iban: 'BE00539007547034' } });
  assert.equal(mauvais.status, 422);
  const parComptable = await appeler(ctrl.modifierVendeur, { user: COMPTABLE, body: { ville: 'Gand' } });
  assert.equal(parComptable.status, 403);
  const parAdmin = await appeler(ctrl.modifierVendeur, { user: ADMIN, body: { ville: 'Gand' } });
  assert.equal(parAdmin.status, 403);

  const bon = await appeler(ctrl.modifierVendeur, {
    user: SUPERADMIN, body: { numero_entreprise: '0312.345.641', numero_tva: 'BE 0312.345.641', iban: 'BE71 0961 2345 6769' },
  });
  assert.equal(bon.status, 200, JSON.stringify(bon.corps));
  const x = await xmlDe(1);
  assert.match(x.corps, /<cbc:EndpointID schemeID="0208">0312345641<\/cbc:EndpointID>/);
  assert.match(x.corps, /<cbc:CompanyID>BE0312345641<\/cbc:CompanyID>/);
  assert.match(x.corps, /<cbc:ID>BE71096123456769<\/cbc:ID>/);
  fs.writeFileSync(path.join(SORTIE, 'xml', 'E07_FACT-2026-0001_vendeur_modifie.xml'), x.corps);

  // retour aux valeurs de démonstration pour la suite
  const audit = (await pool.query(
    "SELECT id_utilisateur, action, nouvelle_valeur FROM journal_audit WHERE entite = 'societe' ORDER BY id_audit DESC LIMIT 1")).rows[0];
  assert.equal(audit.action, 'modification_fiche_entreprise');
  assert.equal(audit.id_utilisateur, SUPERADMIN.id_utilisateur);
  assert.match(audit.nouvelle_valeur, /BE71096123456769/);
  const retour = await appeler(ctrl.modifierVendeur, { user: SUPERADMIN, body: { numero_entreprise: '0412345614', numero_tva: 'BE0412345614', iban: 'BE68539007547034' } });
  assert.equal(retour.status, 200);
  noter({ id: 'E07', critere: 'CA-09', controle: 'C0', facture: 'FACT-2026-0001',
    attendu: 'XML avec les nouvelles valeurs, sans modification du code', obtenu: 'IBAN invalide refusé (422) ; Comptable et Admin refusés (403, matrice « entreprise » : modification réservée au super-admin) ; BCE 0312345641 et IBAN BE71096123456769 présents dans le XML ; modification notée dans journal_audit (auteur, ancienne et nouvelle valeur)', resultat: 'Réussit',
    preuve: { refus_iban: mauvais.corps, xml: 'tests/peppol/resultats/xml/E07_FACT-2026-0001_vendeur_modifie.xml' } });
});

test('E08 · CA-10 / CA-23 — facture à deux taux : 2 lignes, 2 sous-totaux, mêmes montants que l’écran', async () => {
  const x = await xmlDe(2);
  assert.equal(x.status, 200);
  fs.writeFileSync(path.join(SORTIE, 'xml', 'E08_FACT-2026-0002_deux_taux.xml'), x.corps);
  assert.equal((x.corps.match(/<cac:InvoiceLine>/g) || []).length, 2);
  assert.equal((x.corps.match(/<cac:TaxSubtotal>/g) || []).length, 2);
  assert.match(x.corps, /<cbc:TaxableAmount currencyID="EUR">100.00<\/cbc:TaxableAmount>\s*<cbc:TaxAmount currencyID="EUR">6.00/);
  assert.match(x.corps, /<cbc:TaxableAmount currencyID="EUR">200.00<\/cbc:TaxableAmount>\s*<cbc:TaxAmount currencyID="EUR">42.00/);
  assert.match(x.corps, /<cac:TaxTotal>\s*<cbc:TaxAmount currencyID="EUR">48.00/);
  assert.match(x.corps, /<cbc:PayableAmount currencyID="EUR">348.00/);

  const ecran = await lireFacture(pool, 2); // même fonction que l'écran et le PDF (TC-12)
  assert.deepEqual(ecran.ventilation.parTaux.map((g) => [g.taux, g.base, g.tva]), [['6', 10000, 600], ['21', 20000, 4200]]);
  assert.equal(ecran.facture.montantTtc, '348.00');
  noter({ id: 'E08', critere: 'CA-10, CA-23 (écran/XML)', controle: '—', facture: 'FACT-2026-0002 (6 % + 21 %)',
    attendu: '2 InvoiceLine, 2 TaxSubtotal (6,00 / 42,00), TVA 48,00, TTC 348,00', obtenu: 'Identique au centime dans la lecture « écran » et dans le XML', resultat: 'Réussit',
    remarque: 'Le PDF n’a pas pu être comparé ici : son générateur n’est pas dans ce livrable (à rejouer dans l’application).',
    preuve: { xml: 'tests/peppol/resultats/xml/E08_FACT-2026-0002_deux_taux.xml', ventilation: ecran.ventilation } });
});

test('E09 · CA-08 — le XML de SolarPro passe les règles BIS 3.0 contrôlées par la plateforme simulée', async () => {
  const x = await xmlDe(1);
  fs.writeFileSync(path.join(SORTIE, 'xml', 'E09_FACT-2026-0001.xml'), x.corps);
  const erreurs = plateforme.valider(x.corps);
  assert.deepEqual(erreurs, []);
  noter({ id: 'E09', critere: 'CA-08', controle: '—', facture: 'FACT-2026-0001',
    attendu: 'Aucune erreur bloquante', obtenu: '0 erreur sur 27 règles contrôlées (BR-02 à BR-CO-25, PEPPOL-EN16931-R001/R003/R004/R010/R020)', resultat: 'Réussit (sous réserve)',
    remarque: 'À confirmer sur le validateur officiel de la plateforme de l’enseignant : la simulation ne couvre qu’une partie des règles Schematron.',
    preuve: { xml: 'tests/peppol/resultats/xml/E09_FACT-2026-0001.xml' } });
});

// ================================================================= ENVOIS
test('E10 · CA-11 — envoi nominal de la facture de SolarPro : statut et référence de la plateforme', async () => {
  const r = await envoyer(1);
  assert.equal(r.status, 200, JSON.stringify(r.corps));
  assert.equal(r.corps.data.statut, 'accepte');
  assert.match(r.corps.data.reference_plateforme, /^TST-/);
  const [t] = await transmissions(1);
  assert.equal(t.nb_tentatives, 1);
  assert.ok(t.xml_envoye.includes('FACT-2026-0001'));
  assert.equal(t.xml_sha256.length, 64);
  const ev = await evenements(t.id_transmission);
  assert.deepEqual(ev.map((e) => e.nouveau_statut), ['en_attente', 'envoye', 'accepte']);
  assert.equal(postsPour('FACT-2026-0001').length, 1);
  noter({ id: 'E10', critere: 'CA-11', controle: 'C0–C6', facture: 'FACT-2026-0001 (SolarPro)',
    attendu: 'Transmission avec le statut et la référence renvoyés par la plateforme', obtenu: `${r.status} — « ${r.corps.message} »`, resultat: 'Réussit',
    preuve: { transmission: r.corps.data, historique: ev.map((e) => e.nouveau_statut).join(' → ') } });
});

test('E11 · CA-13 / C5 — renvoi d’une facture déjà transmise : 422, rien n’est envoyé', async () => {
  const avant = nbAppels((a) => a.methode === 'POST');
  const r = await envoyer(1);
  assert.equal(r.status, 422);
  assert.match(r.corps.message, /^Facture déjà transmise le .+ \(référence TST-/);
  assert.equal(nbAppels((a) => a.methode === 'POST'), avant);
  assert.equal((await transmissions(1)).length, 1);
  noter({ id: 'E11', critere: 'CA-13', controle: 'C5', facture: 'FACT-2026-0001',
    attendu: '422, rien n’est envoyé, date du premier envoi affichée', obtenu: `${r.status} — « ${r.corps.message} »`, resultat: 'Réussit',
    preuve: { reponse: r.corps, nouveaux_appels: 0, lignes_transmission: 1 } });
});

test('E12 · CA-12 — plateforme en panne : message clair en moins de 30 s, application utilisable, renvoi sans doublon', async () => {
  try {
    // a) panne PENDANT l'envoi (annuaire joignable, envoi en HTTP 500) → transmission « erreur »
    plateforme.etat.mode = 'erreur500_envoi';
    const r1 = await envoyer(9);
    plateforme.etat.mode = 'normal';
    assert.equal(r1.status, 502, JSON.stringify(r1.corps));
    assert.equal(r1.corps.data.statut, 'erreur');
    assert.ok(r1.ms < 30000);

    // b) plateforme complètement arrêtée (port fermé) : bloquée dès C3, rien n'est créé
    nouveauService({ url: 'http://127.0.0.1:9' });
    const r2 = await envoyer(9);
    assert.equal(r2.status, 503, JSON.stringify(r2.corps));
    assert.equal(r2.corps.code, 'C3');
    assert.ok(r2.ms < 30000);
    const l = await appeler(ctrl.listerTransmissions, { user: ADMIN }); // l'application reste utilisable
    assert.equal(l.status, 200);

    // c) retour de la plateforme : renvoi
    nouveauService();
    const r3 = await envoyer(9);
    assert.equal(r3.status, 200, JSON.stringify(r3.corps));
    const lignes = await transmissions(9);
    assert.equal(lignes.length, 1);
    assert.equal(lignes[0].statut, 'accepte');
    assert.equal(lignes[0].nb_tentatives, 2);
    assert.equal(postsPour('FACT-2026-0009').length, 1);
    const ev = await evenements(lignes[0].id_transmission);
    noter({ id: 'E12', critere: 'CA-12', controle: '—', facture: 'FACT-2026-0009',
      attendu: 'Transmission « erreur », message clair < 30 s, autres écrans utilisables ; renvoi possible',
      obtenu: `panne à l’envoi → ${r1.status} en ${r1.ms} ms, transmission « erreur » (« ${r1.corps.message} ») ; plateforme arrêtée → ${r2.status} en ${r2.ms} ms au contrôle C3 (« ${r2.corps.message} »), aucune transmission créée ; liste ${l.status} ; renvoi → ${r3.status}, 1 seule ligne, nb_tentatives = 2`,
      resultat: 'Réussit en partie',
      remarque: 'Écart avec la formulation de CA-12 : quand la plateforme est entièrement arrêtée, la panne est détectée dès la consultation de l’annuaire (C3) ; aucune transmission n’est créée, donc il n’y a pas de ligne « erreur ». Le message est clair et rien n’est perdu. Proposition : reformuler CA-12 ou accepter ce comportement.',
      preuve: { historique: ev.map((e) => `${e.tentative}:${e.nouveau_statut}${e.detail ? ` (${e.detail})` : ''}`), reponse_arret: r2.corps } });
  } finally {
    plateforme.etat.mode = 'normal';
    nouveauService();
  }
});

test('E13 · Délai dépassé — la plateforme a reçu la facture : le renvoi ne crée pas de doublon', async () => {
  try {
  nouveauService({ delaiMs: 800 });
  plateforme.etat.mode = 'lent';
  plateforme.etat.lenteurMs = 1500;
  const r1 = await envoyer(11);
  assert.equal(r1.status, 504);
  assert.match(r1.corps.data.motif, /^réponse non reçue/);
  await new Promise((f) => setTimeout(f, 1200)); // la plateforme finit par traiter le document
  const postsAvant = nbAppels((a) => a.methode === 'POST');
  const r2 = await envoyer(11);
  assert.equal(r2.status, 200, JSON.stringify(r2.corps));
  assert.equal(nbAppels((a) => a.methode === 'POST'), postsAvant, 'aucun nouvel envoi');
  assert.equal(postsPour('FACT-2026-0011').length, 1, 'un seul document chez le client');
  const [t] = await transmissions(11);
  assert.equal(t.statut, 'accepte');
  noter({ id: 'E13', critere: '6.1 c « Délai dépassé »', controle: '—', facture: 'FACT-2026-0011',
    attendu: 'Erreur « réponse non reçue » ; avant renvoi, recherche par référence ; pas de doublon', obtenu: `${r1.status} « ${r1.corps.message} » ; renvoi → ${r2.status} « ${r2.corps.message} » ; 0 nouvel envoi`, resultat: 'Réussit',
    remarque: 'Délai réduit à 0,8 s pour l’essai (30 s en production, PEPPOL_TIMEOUT_MS). Repose sur une recherche par identifiant de message : à vérifier sur la vraie plateforme (Q6).',
    preuve: { transmission: { statut: t.statut, reference: t.reference_plateforme } } });
  } finally {
    plateforme.etat.mode = 'normal';
    nouveauService();
  }
});

test('E14 · CA-14 / TC-06 — rejet par la plateforme, correction, renvoi : une seule facture, 2 tentatives', async () => {
  const r1 = await envoyer(8);
  assert.equal(r1.status, 422);
  assert.equal(r1.corps.data.statut, 'rejete');
  assert.match(r1.corps.data.motif, /BR-25/);
  await pool.query("UPDATE ligne_facture SET description_personnalisee = 'Panneau solaire 400 Wc' WHERE id_facture = 8");
  const r2 = await envoyer(8);
  assert.equal(r2.status, 200);
  const lignes = await transmissions(8);
  assert.equal(lignes.length, 1);
  assert.equal(lignes[0].nb_tentatives, 2);
  const docs = postsPour('FACT-2026-0008');
  assert.equal(docs.filter((d) => d.reponse.statut === 'accepte').length, 1, 'une seule facture parvient au client');
  const ev = await evenements(lignes[0].id_transmission);
  noter({ id: 'E14', critere: 'CA-14', controle: '—', facture: 'FACT-2026-0008 (désignation vide)',
    attendu: 'Une seule facture parvient au client et nb_tentatives = 2', obtenu: `1er envoi ${r1.status} rejete (« ${r1.corps.data.motif} ») ; renvoi ${r2.status} accepte ; 1 ligne ; nb_tentatives = 2`, resultat: 'Réussit',
    preuve: { historique: ev.map((e) => `${e.tentative}:${e.nouveau_statut}`) } });
});

test('E15 · CA-20 / TC-10 — 5 demandes d’envoi simultanées : une seule transmission, un seul appel', async () => {
  const postsAvant = nbAppels((a) => a.methode === 'POST');
  const reps = await Promise.all([1, 2, 3, 4, 5].map(() => envoyer(10)));
  const codes = reps.map((r) => r.status).sort();
  assert.deepEqual(codes, [200, 422, 422, 422, 422]);
  assert.equal((await transmissions(10)).length, 1);
  assert.equal(nbAppels((a) => a.methode === 'POST') - postsAvant, 1);
  noter({ id: 'E15', critere: 'CA-20', controle: 'C5 + index ux_transmission_active', facture: 'FACT-2026-0010',
    attendu: 'Une seule transmission, un seul appel, les autres demandes reçoivent 422', obtenu: `codes ${codes.join(', ')} ; 1 ligne ; 1 appel POST`, resultat: 'Réussit',
    preuve: { messages_refus: reps.filter((r) => r.status === 422).map((r) => r.corps.message) } });
});

test('E16 · Réponse différée — statut « envoye » puis consultation par référence', async () => {
  plateforme.etat.mode = 'asynchrone';
  const r1 = await envoyer(12);
  plateforme.etat.mode = 'normal';
  assert.equal(r1.status, 202);
  assert.equal(r1.corps.data.statut, 'envoye');
  const r2 = await appeler(ctrl.actualiser, { user: ADMIN, params: { id: String(r1.corps.data.id_transmission) } });
  assert.equal(r2.status, 200);
  assert.equal(r2.corps.data.statut, 'accepte');
  noter({ id: 'E16', critere: 'EF-PEP-002 (statut)', controle: '—', facture: 'FACT-2026-0012',
    attendu: 'Envoi « envoye » puis « accepte » après consultation', obtenu: `${r1.status} envoye → actualisation ${r2.status} accepte`, resultat: 'Réussit',
    preuve: { reference: r2.corps.data.reference_plateforme } });
});

test('E18 · Facture sans lignes de facture — reprise des lignes du devis, avec avertissement', async () => {
  const x = await xmlDe(13);
  assert.equal(x.status, 200, JSON.stringify(x.corps));
  assert.equal((x.corps.match(/<cac:InvoiceLine>/g) || []).length, 1);
  assert.match(x.corps, /<cbc:LineExtensionAmount currencyID="EUR">2500.00/);
  fs.writeFileSync(path.join(SORTIE, 'xml', 'E18_FACT-2026-0013_lignes_du_devis.xml'), x.corps);
  const r = await envoyer(13);
  assert.equal(r.status, 200, JSON.stringify(r.corps));
  assert.match(r.corps.avertissement, /lignes du devis/);
  noter({ id: 'E18', critere: 'TC-12 (écart connu)', controle: 'C4', facture: 'FACT-2026-0013 (convertie du devis DEV-2026-0101, sans ligne_facture)',
    attendu: 'XML construit sur des lignes réelles ; envoi possible ; écart signalé', obtenu: `XML : 1 InvoiceLine de 2 500,00 € ; envoi ${r.status} ; avertissement « ${r.corps.avertissement} »`, resultat: 'Réussit',
    remarque: 'Solution transitoire : la conversion devis → facture (devis.controller.js) doit copier les lignes dans ligne_facture (TC-12).',
    preuve: { xml: 'tests/peppol/resultats/xml/E18_FACT-2026-0013_lignes_du_devis.xml' } });
});

test('E17 · Table des transmissions — vue d’ensemble pour l’Admin et le Comptable', async () => {
  const l = await appeler(ctrl.listerTransmissions, { user: COMPTABLE });
  assert.equal(l.status, 200);
  const lignes = l.corps.data;
  const parStatut = lignes.reduce((m, t) => ({ ...m, [t.statut]: (m[t.statut] || 0) + 1 }), {});
  assert.deepEqual(parStatut, { accepte: 7 });
  noter({ id: 'E17', critere: 'Livrable « table des transmissions »', controle: '—', facture: 'toutes',
    attendu: 'Une ligne par facture transmise, sans doublon', obtenu: `${lignes.length} transmissions, toutes « accepte », aucun doublon`, resultat: 'Réussit',
    preuve: { table: lignes.map(({ numero_facture, statut, reference_plateforme, nb_tentatives }) => ({ numero_facture, statut, reference_plateforme, nb_tentatives })) } });
});
