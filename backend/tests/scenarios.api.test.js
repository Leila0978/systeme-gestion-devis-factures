/**
 * Test des scénarios (21 étapes) : inscription, client particulier, client professionnel,
 * et solde après acompte avec des montants qui posent un problème d'arrondi (test du prof).
 * Chaque scénario suit le parcours complet de l'application par l'API, avec les vrais rôles :
 *   inscription → demande de devis (client) → acceptation et facture (admin)
 *   → écriture comptable automatique → paiement (admin) / PEPPOL / note de crédit.
 * Lancer :  npm run test:scenarios
 * Prérequis : base omc_integ installée (README, install-mac.sh) et MODULE_COMPTABLE=1 ou absent.
 * Chaque lancement crée ses propres comptes (suffixe S) : les données de démonstration ne sont pas touchées.
 */
process.env.NODE_ENV = 'test';
const request = require('supertest');
const app = require('../src/server');
const { sequelize } = require('../src/config/database');

jest.setTimeout(60000);

const S = Date.now(); // suffixe unique : le test peut être relancé sans nettoyer la base
const bearer = (t) => ({ Authorization: `Bearer ${t}` });
const TVA_VALIDE = 'BE0412345614';   // clé modulo 97 correcte
const TVA_INVALIDE = 'BE0412345615'; // même numéro, mauvaise clé

const connexion = async (email, mot_de_passe) => {
  const r = await request(app).post('/api/auth/login').send({ email, mot_de_passe });
  if (r.status !== 200) throw new Error(`Connexion impossible pour ${email} (${r.status})`);
  return r.body.token;
};
const inscription = (donnees) => request(app).post('/api/auth/register').send({
  nom: 'Scénario', mot_de_passe: 'Client1234!', adresse: 'Rue du Test 1', ville: 'Bruxelles', code_postal: '1000', ...donnees,
});
const demandeDevis = (token, nom) => request(app).post('/api/devis').set(bearer(token))
  .send({ notes: nom, lignes: [{ description_personnalisee: 'Installation de panneaux', quantite: 1, prix_unitaire: 1000 }] });
const factures = async (token) => (await request(app).get('/api/factures').set(bearer(token))).body.data;
const facture = async (id) => (await factures(ADM)).find((f) => f.id_facture === id);

let ADM, CPT;
beforeAll(async () => {
  ADM = await connexion('admin@omc.be', 'admin123');
  CPT = await connexion('comptable@omc.be', 'Comptable123!');
});
afterAll(async () => { await sequelize.close(); });

// ---------------------------------------------------------------------------
describe('Scénario 1 — Inscription', () => {
  test('S01 un particulier s\'inscrit : 201, compte client', async () => {
    const r = await inscription({ prenom: 'Paul', email: `particulier.${S}@test.be`, type_client: 'particulier' });
    expect(r.status).toBe(201);
    expect(r.body.data.role).toBe('client');
    expect(r.body.data.id_client).toBeTruthy();
  });

  test('S02 une entreprise sans numéro de TVA est refusée : 422', async () => {
    const r = await inscription({ prenom: 'Sans', email: `pro.sans.${S}@test.be`, type_client: 'professionnel' });
    expect(r.status).toBe(422);
    expect(r.body.message).toMatch(/TVA/);
  });

  test('S03 une entreprise avec un numéro de TVA belge invalide est refusée : 422', async () => {
    const r = await inscription({ prenom: 'Faux', email: `pro.faux.${S}@test.be`, type_client: 'professionnel', numero_tva: TVA_INVALIDE });
    expect(r.status).toBe(422);
    expect(r.body.message).toMatch(/invalide/i);
  });

  test('S04 une entreprise avec un numéro de TVA valide s\'inscrit : 201, compte client', async () => {
    const r = await inscription({ prenom: 'Pro', email: `pro.${S}@test.be`, type_client: 'professionnel', numero_tva: TVA_VALIDE });
    expect(r.status).toBe(201);
    expect(r.body.data.role).toBe('client');
  });

  test('S05 une adresse e-mail déjà utilisée est refusée : 422', async () => {
    const r = await inscription({ prenom: 'Paul', email: `particulier.${S}@test.be`, type_client: 'particulier' });
    expect(r.status).toBe(422);
  });
});

// ---------------------------------------------------------------------------
describe('Scénario 2 — Client particulier : devis → facture → écriture → paiement', () => {
  let CL, idDevis, idFacture;
  beforeAll(async () => { CL = await connexion(`particulier.${S}@test.be`, 'Client1234!'); });

  test('S06 le client envoie une demande de devis de 1 000 € HT : 201', async () => {
    const r = await demandeDevis(CL, 'Scénario particulier');
    expect(r.status).toBe(201);
    idDevis = r.body.data.id_devis;
    expect(idDevis).toBeTruthy();
  });

  test('S07 un devis non accepté ne peut pas devenir une facture : 422', async () => {
    const r = await request(app).post(`/api/devis/${idDevis}/convertir-facture`).set(bearer(ADM));
    expect(r.status).toBe(422);
  });

  test('S07b l\'admin ne peut pas accepter le devis à la place du client : 403', async () => {
    const r = await request(app).patch(`/api/devis/${idDevis}/statut`).set(bearer(ADM)).send({ statut: 'accepte' });
    expect(r.status).toBe(403);
  });

  test('S07c le client ne peut pas accepter un devis pas encore envoyé : 422', async () => {
    const r = await request(app).patch(`/api/devis/${idDevis}/reponse`).set(bearer(CL)).send({ decision: 'accepte' });
    expect(r.status).toBe(422);
  });

  test('S08 l\'admin envoie le devis, le client l\'accepte, l\'admin le facture : facture émise, numéro F-AAAA-NNN, écriture créée', async () => {
    const e = await request(app).patch(`/api/devis/${idDevis}/statut`).set(bearer(ADM)).send({ statut: 'envoye' });
    expect(e.status).toBe(200);
    const a = await request(app).patch(`/api/devis/${idDevis}/reponse`).set(bearer(CL)).send({ decision: 'accepte' });
    expect(a.status).toBe(200);
    const r = await request(app).post(`/api/devis/${idDevis}/convertir-facture`).set(bearer(ADM));
    expect(r.status).toBe(201);
    idFacture = r.body.data.id_facture;
    expect(r.body.data.numero_facture).toMatch(/^F-\d{4}-\d{3}$/);
    expect(r.body.data.statut_document).toBe('emise');
    expect(r.body.data.numero_ecriture).toBeTruthy();
    expect(parseFloat(r.body.data.montant_ttc)).toBeCloseTo(1210, 2);
  });

  test('S08b un devis accepté ne se modifie plus, même ses notes : 422', async () => {
    const avant = await request(app).get(`/api/devis/${idDevis}`).set(bearer(ADM));
    const r = await request(app).put(`/api/devis/${idDevis}`).set(bearer(ADM)).send({ notes: 'Notes modifiées après acceptation' });
    expect(r.status).toBe(422);
    const apres = await request(app).get(`/api/devis/${idDevis}`).set(bearer(ADM));
    expect(apres.body.data.notes).toBe(avant.body.data.notes);
  });

  test('S09 le client voit sa facture dans son espace', async () => {
    const liste = await factures(CL);
    expect(liste.map((f) => f.id_facture)).toContain(idFacture);
  });

  test('S10 PEPPOL refusé pour un particulier (C1) : 422, la facture part en PDF', async () => {
    const r = await request(app).post(`/api/peppol/facture/${idFacture}/send`).set(bearer(ADM)).send({});
    expect(r.status).toBe(422);
    expect(r.body.code).toBe('C1');
  });

  test('S11 l\'admin enregistre le paiement complet : facture payée, reste à 0', async () => {
    const r = await request(app).post(`/api/factures/${idFacture}/paiement`).set(bearer(ADM))
      .send({ date: '2027-01-15', montant: 1210, mode: 'virement', reference: `SC-${S}-P` });
    expect(r.status).toBe(201);
    expect(r.body.data.numero_ecriture).toBeTruthy();
    const f = await facture(idFacture);
    expect(f.statut_paiement).toBe('payee');
    expect(parseFloat(f.montant_restant)).toBeCloseTo(0, 2);
  });
});

// ---------------------------------------------------------------------------
describe('Scénario 3 — Client professionnel : acompte, solde, PEPPOL, note de crédit', () => {
  let CL, idDevis, idAcompte, idSolde;
  beforeAll(async () => { CL = await connexion(`pro.${S}@test.be`, 'Client1234!'); });

  test('S12 le client professionnel demande un devis, l\'admin l\'envoie, le client l\'accepte', async () => {
    const d = await demandeDevis(CL, 'Scénario professionnel');
    expect(d.status).toBe(201);
    idDevis = d.body.data.id_devis;
    const e = await request(app).patch(`/api/devis/${idDevis}/statut`).set(bearer(ADM)).send({ statut: 'envoye' });
    expect(e.status).toBe(200);
    const a = await request(app).patch(`/api/devis/${idDevis}/reponse`).set(bearer(CL)).send({ decision: 'accepte' });
    expect(a.status).toBe(200);
  });

  test('S13 facture d\'acompte de 30 % : 300 € HT + 63 € TVA = 363 €', async () => {
    const r = await request(app).post(`/api/devis/${idDevis}/convertir-facture`).set(bearer(ADM))
      .send({ type: 'acompte', pourcentage: 30 });
    expect(r.status).toBe(201);
    idAcompte = r.body.data.id_facture;
    expect(r.body.data.type_facture).toBe('acompte');
    expect(parseFloat(r.body.data.montant_ht)).toBeCloseTo(300, 2);
    expect(parseFloat(r.body.data.montant_ttc)).toBeCloseTo(363, 2);
    expect(r.body.data.numero_ecriture).toBeTruthy();
  });

  test('S14 facture de solde : 700 € HT + 147 € TVA = 847 € (acompte + solde = devis)', async () => {
    const r = await request(app).post(`/api/devis/${idDevis}/convertir-facture`).set(bearer(ADM))
      .send({ type: 'solde' });
    expect(r.status).toBe(201);
    idSolde = r.body.data.id_facture;
    expect(parseFloat(r.body.data.montant_ttc)).toBeCloseTo(847, 2);
    const acompte = await facture(idAcompte);
    expect(parseFloat(acompte.montant_ttc) + parseFloat(r.body.data.montant_ttc)).toBeCloseTo(1210, 2);
  });

  test('S15 le devis est entièrement facturé : une nouvelle facture est refusée (422)', async () => {
    const r = await request(app).post(`/api/devis/${idDevis}/convertir-facture`).set(bearer(ADM)).send({ type: 'solde' });
    expect(r.status).toBe(422);
  });

  test('S16 XML PEPPOL de la facture de solde : 200, n° d\'entreprise du client et montant TTC', async () => {
    const r = await request(app).get(`/api/peppol/facture/${idSolde}/xml`).set(bearer(ADM));
    expect(r.status).toBe(200);
    const xml = r.text;
    expect(xml).toMatch(/<Invoice/);
    expect(xml).toContain('0412345614');
    expect(xml).toMatch(/847\.00/);
  });

  test('S17 note de crédit de 100 € HT sur le solde : 201, comptabilisée, reste diminué de 121 €', async () => {
    const l = await request(app).get(`/api/factures/${idSolde}/lignes`).set(bearer(ADM));
    expect(l.status).toBe(200);
    const idLigne = l.body.data.lignes[0].id_ligne_facture;
    const avant = parseFloat((await facture(idSolde)).montant_restant);
    const r = await request(app).post(`/api/factures/${idSolde}/note-credit`).set(bearer(ADM))
      .send({ motif: 'Scénario : geste commercial', lignes: [{ id_ligne_facture: idLigne, montant_ht: 100 }] });
    expect(r.status).toBe(201);
    expect(r.body.message).toMatch(/NC-\d{4}-\d{3}/);
    expect(parseFloat((await facture(idSolde)).montant_restant)).toBeCloseTo(avant - 121, 2);
  });

  test('S18 après les 3 scénarios, la balance reste équilibrée (débits = crédits)', async () => {
    const r = await request(app).get('/api/comptabilite/balance').set(bearer(CPT));
    expect(r.status).toBe(200);
    const somme = (k) => r.body.data.reduce((s, x) => s + parseFloat(x[k]), 0);
    expect(somme('total_debit')).toBeCloseTo(somme('total_credit'), 2);
  });
});

// ---------------------------------------------------------------------------
// Bug signalé par le prof : sur 120 devis, l'acompte de 30 % passait toujours mais le solde
// était refusé ~1 fois sur 4 (« dépasse le reste à facturer » / « le solde doit être égal au
// reste à facturer »), car la TVA arrondie facture par facture s'écarte d'1 centime du devis.
// Ces 12 montants HT produisent tous cet écart (calculé à l'avance).
const MONTANTS_ARRONDI = [5295.01, 4813.25, 8370.36, 8093.08, 4770.22, 6298.69, 9552.15, 3428.49, 334.06, 6910.98, 9947.69, 9340.40];

describe('Scénario 4 — Solde après acompte de 30 % : arrondis de TVA', () => {
  let CL;
  const soldes = [];
  beforeAll(async () => { CL = await connexion(`pro.${S}@test.be`, 'Client1234!'); });

  test('S19 12 devis « difficiles » : acompte puis solde toujours acceptés, acompte + solde = devis au centime', async () => {
    for (const prix of MONTANTS_ARRONDI) {
      const d = await request(app).post('/api/devis').set(bearer(CL))
        .send({ notes: `Arrondi ${prix}`, lignes: [{ description_personnalisee: 'Installation', quantite: 1, prix_unitaire: prix }] });
      expect(d.status).toBe(201);
      const id = d.body.data.id_devis;
      const ttcDevis = parseFloat(d.body.data.montant_ttc);
      await request(app).patch(`/api/devis/${id}/statut`).set(bearer(ADM)).send({ statut: 'envoye' });
      await request(app).patch(`/api/devis/${id}/reponse`).set(bearer(CL)).send({ decision: 'accepte' });
      const a = await request(app).post(`/api/devis/${id}/convertir-facture`).set(bearer(ADM)).send({ type: 'acompte', pourcentage: 30 });
      expect(a.status).toBe(201);
      const s = await request(app).post(`/api/devis/${id}/convertir-facture`).set(bearer(ADM)).send({ type: 'solde' });
      if (s.status !== 201) throw new Error(`Solde refusé pour ${prix} € : ${s.body.message}`);
      const total = Math.round((parseFloat(a.body.data.montant_ttc) + parseFloat(s.body.data.montant_ttc)) * 100);
      expect(total).toBe(Math.round(ttcDevis * 100));
      expect(Math.abs(parseFloat(s.body.data.ajustement_tva))).toBeLessThanOrEqual(0.01);
      soldes.push(s.body.data);
    }
  });

  test('S20 XML PEPPOL d\'un solde ajusté : TVA du XML = TVA de la facture', async () => {
    const f = soldes.find((x) => parseFloat(x.ajustement_tva) !== 0) || soldes[0];
    const r = await request(app).get(`/api/peppol/facture/${f.id_facture}/xml`).set(bearer(ADM));
    expect(r.status).toBe(200);
    const tvaXml = (r.text.match(/<cac:TaxTotal>\s*<cbc:TaxAmount[^>]*>([\d.]+)</) || [])[1];
    expect(parseFloat(tvaXml)).toBeCloseTo(parseFloat(f.montant_tva), 2);
  });

  test('S21 la balance reste équilibrée après les soldes ajustés', async () => {
    const r = await request(app).get('/api/comptabilite/balance').set(bearer(CPT));
    expect(r.status).toBe(200);
    const somme = (k) => r.body.data.reduce((t, x) => t + parseFloat(x[k]), 0);
    expect(somme('total_debit')).toBeCloseTo(somme('total_credit'), 2);
  });
});
