/**
 * Tests d'intégration de l'API /api/tva (partie 3) sur la BASE DE TEST omc_tva
 * (schema.sql + 002 + échafaudage partie 2 + 10_tva_etat.sql + jeu de test T4 2026).
 * Lancer : DB_NAME=omc_tva DB_USER=postgres DB_PASSWORD= npx jest tests/tva.api.test.js --forceExit
 */
process.env.PORT = process.env.PORT_TEST || '5099';
process.env.DB_NAME = process.env.DB_NAME || 'omc_tva';
process.env.NODE_ENV = 'test';

const request = require('supertest');
const app = require('../src/server');
const { sequelize } = require('../src/config/database');

const connexion = async (email) => {
  const r = await request(app).post('/api/auth/login').send({ email, mot_de_passe: 'Test1234!' });
  expect(r.status).toBe(200);
  return { Authorization: `Bearer ${r.body.token || r.body.data?.token}` };
};

let comptable, admin, client;
beforeAll(async () => {
  comptable = await connexion('comptable.test@omc.be');
  admin = await connexion('admin.test@omc.be');
  client = await connexion('client.test@omc.be');
});
afterAll(async () => { await sequelize.close(); });

const T4 = '/api/tva/etat?annee=2026&numero=4&periodicite=trimestrielle';

describe('État de TVA du 4e trimestre 2026', () => {
  let d;
  beforeAll(async () => {
    const r = await request(app).get(T4).set(comptable);
    expect(r.status).toBe(200);
    d = r.body.data;
  });
  test('période', () => {
    expect(d.periode).toMatchObject({ debut: '2026-10-01', fin: '2026-12-31', libelle: 'T4 2026' });
  });
  test('seuls les documents émis de la période sont repris (brouillon et T3 exclus)', () => {
    expect(d.documents).toEqual({ factures_vente: 5, factures_achat: 3 });
  });
  test('TVA due par taux (note de crédit déduite)', () => {
    expect(d.etat.ventes).toEqual([
      { taux: 21, base: 2654, tva: 557.34 },
      { taux: 6, base: 1000, tva: 60 },
      { taux: 0, base: 598.5, tva: 0 },
    ]);
    expect(d.etat.totaux.tva_due).toBe(617.34);
  });
  test('TVA déductible par taux (50 % sur le carburant, 0 € sur l\'achat au particulier)', () => {
    expect(d.etat.achats).toEqual([
      { taux: 21, base: 3100, tva: 651, tva_deductible: 640.5 },
      { taux: 0, base: 200, tva: 0, tva_deductible: 0 },
    ]);
    expect(d.etat.totaux.tva_deductible).toBe(640.5);
  });
  test('solde : 23,16 € à récupérer', () => {
    expect(d.etat.totaux.solde).toBe(-23.16);
    expect(d.etat.totaux.sens).toBe('à récupérer');
  });
  test('concordance : écart de 84 € (FACT-2026-0105 non comptabilisée)', () => {
    expect(d.concordance.statut).toBe('ecart');
    expect(d.concordance.anomalies).toEqual([expect.objectContaining({ type: 'facture_non_comptabilisee', document: 'FACT-2026-0105', ecart: -84 })]);
    expect(d.concordance.totaux).toMatchObject({ tva_due_factures: 617.34, tva_due_ecritures_451: 533.34, ecart_ventes: -84, ecart_achats: 0 });
  });
});

describe('Périodicité mensuelle', () => {
  test.each([[10, -105], [11, 102], [12, -20.16]])('mois %i : solde %d €', async (mois, solde) => {
    const r = await request(app).get(`/api/tva/etat?annee=2026&numero=${mois}&periodicite=mensuelle`).set(comptable);
    expect(r.status).toBe(200);
    expect(r.body.data.etat.totaux.solde).toBe(solde);
  });
  test('la somme des 3 mois égale le trimestre', () => {
    expect(Math.round((-105 + 102 - 20.16) * 100) / 100).toBe(-23.16);
  });
  test('le Comptable change le paramètre ; l\'état suit le paramètre de l\'entreprise', async () => {
    let r = await request(app).put('/api/tva/parametres').set(comptable).send({ periodicite_tva: 'mensuelle' });
    expect(r.status).toBe(200);
    r = await request(app).get('/api/tva/etat?annee=2026&numero=12').set(comptable);
    expect(r.body.data.periode.libelle).toBe('décembre 2026');
    r = await request(app).put('/api/tva/parametres').set(comptable).send({ periodicite_tva: 'trimestrielle' });
    expect(r.body.data.periodicite_tva).toBe('trimestrielle');
  });
  test('valeur de paramètre invalide refusée (400)', async () => {
    const r = await request(app).put('/api/tva/parametres').set(comptable).send({ periodicite_tva: 'annuelle' });
    expect(r.status).toBe(400);
  });
});

describe('Droits d\'accès (matrice 5.1)', () => {
  test('sans jeton : 401', async () => { expect((await request(app).get(T4)).status).toBe(401); });
  test('client : 403', async () => { expect((await request(app).get(T4).set(client)).status).toBe(403); });
  test('admin : lecture refusée (403), seuls le comptable et le super-admin lisent la TVA', async () => { expect((await request(app).get(T4).set(admin)).status).toBe(403); });
  test('admin : modification du paramètre refusée (403)', async () => {
    expect((await request(app).put('/api/tva/parametres').set(admin).send({ periodicite_tva: 'mensuelle' })).status).toBe(403);
  });
});

describe('Erreurs de saisie', () => {
  test('trimestre 5 : 400', async () => {
    expect((await request(app).get('/api/tva/etat?annee=2026&numero=5&periodicite=trimestrielle').set(comptable)).status).toBe(400);
  });
  test('paramètres manquants : 400', async () => {
    expect((await request(app).get('/api/tva/etat').set(comptable)).status).toBe(400);
  });
});

describe('Export CSV', () => {
  test('fichier CSV lisible par Excel', async () => {
    const r = await request(app).get(T4 + '&format=csv').set(comptable);
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toMatch(/text\/csv/);
    expect(r.text).toContain('617,34');
    expect(r.text).toContain('à récupérer;23,16');
  });
});

describe('Concordance rétablie après comptabilisation', () => {
  test('on comptabilise FACT-2026-0105 : l\'état devient concordant', async () => {
    const t = await sequelize.transaction();
    try {
      await sequelize.query(`
        INSERT INTO ecriture (numero, date_ecriture, libelle, statut, id_journal, id_facture)
        SELECT 'VEN-2026-0105', DATE '2026-12-10', 'FACT-2026-0105', 'validee', j.id_journal, f.id_facture
        FROM journal j, facture f WHERE j.code = 'VEN' AND f.numero_facture = 'FACT-2026-0105';
        INSERT INTO ligne_ecriture (debit, credit, id_ecriture, id_compte)
        SELECT v.d, v.c, (SELECT id_ecriture FROM ecriture WHERE numero = 'VEN-2026-0105'), (SELECT id_compte FROM compte_comptable WHERE numero = v.n)
        FROM (VALUES (484.00, 0, '400000'), (0, 400.00, '700000'), (0, 84.00, '451000')) AS v(d, c, n);`, { transaction: t });
      await t.commit();
      const r = await request(app).get(T4).set(comptable);
      expect(r.body.data.concordance.statut).toBe('concordant');
      expect(r.body.data.concordance.totaux.ecart_ventes).toBe(0);
    } finally {
      // remise du jeu de test dans son état initial
      await sequelize.query(`DELETE FROM ecriture WHERE numero = 'VEN-2026-0105'`);
    }
  });
});
