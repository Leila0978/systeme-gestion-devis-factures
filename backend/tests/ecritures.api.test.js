/**
 * Écritures demandées par le prof (point 11) : acompte, solde, note de crédit sur acompte,
 * note de crédit d'achat, amortissement et crédit (emprunt) ; exercice à date de début libre (point 7).
 * Lancer :  npm run test:ecritures
 * Prérequis : base omc_integ avec migrations/ecritures_acompte_achat.sql (install-mac.sh l'exécute).
 * Chaque lancement crée ses propres documents (suffixe S) : les données de démo ne sont pas touchées.
 */
process.env.NODE_ENV = 'test';
const request = require('supertest');
const { QueryTypes } = require('sequelize');
const app = require('../src/server');
const { sequelize } = require('../src/config/database');

jest.setTimeout(60000);

const S = Date.now();
const bearer = (t) => ({ Authorization: `Bearer ${t}` });
const connexion = async (email, mot_de_passe) => {
  const r = await request(app).post('/api/auth/login').send({ email, mot_de_passe });
  if (r.status !== 200) throw new Error(`Connexion impossible pour ${email} (${r.status})`);
  return r.body.token;
};

// Lignes d'une écriture, regroupées par compte : { '400': { d: 363, c: 0 }, ... }
const lignes = async (where, replacements) => {
  const rows = await sequelize.query(
    `SELECT e.numero AS ecriture, j.code AS journal, c.numero AS compte, SUM(l.debit) AS d, SUM(l.credit) AS c, e.statut
     FROM ecriture e JOIN journal j ON j.id_journal = e.id_journal
     JOIN ligne_ecriture l ON l.id_ecriture = e.id_ecriture
     JOIN compte_comptable c ON c.id_compte = l.id_compte
     WHERE ${where} GROUP BY e.numero, j.code, c.numero, e.statut`,
    { replacements, type: QueryTypes.SELECT });
  const out = { journal: rows[0]?.journal, statut: rows[0]?.statut, comptes: {} };
  for (const r of rows) out.comptes[r.compte] = { d: parseFloat(r.d), c: parseFloat(r.c) };
  return out;
};
const equilibree = (e) => {
  const v = Object.values(e.comptes);
  return Math.round(v.reduce((s, x) => s + x.d, 0) * 100) === Math.round(v.reduce((s, x) => s + x.c, 0) * 100);
};

let ADM, CPT, CL, idDevis, idAcompte, idSolde, idTaux21, idFournisseur, idAchat;

beforeAll(async () => {
  ADM = await connexion('admin@omc.be', 'admin123');
  CPT = await connexion('comptable@omc.be', 'Comptable123!');
  const r = await request(app).post('/api/auth/register').send({
    nom: 'Ecritures', prenom: 'Test', email: `ecritures.${S}@test.be`, mot_de_passe: 'Client1234!',
    adresse: 'Rue du Test 1', ville: 'Bruxelles', code_postal: '1000' });
  CL = r.body.token;
  const taux = await request(app).get('/api/devis/taux').set(bearer(ADM));
  idTaux21 = taux.body.data.find((t) => parseFloat(t.taux) === 21).id_taux;
});
afterAll(async () => { await sequelize.close(); });

describe('Ventes : acompte, solde, note de crédit sur acompte', () => {
  test('EC1 facture d\'acompte de 30 % : 400 D 363 / 46 C 300 / 451 C 63 — pas de vente en 700', async () => {
    const d = await request(app).post('/api/devis').set(bearer(CL))
      .send({ notes: 'Écritures acompte', lignes: [{ description_personnalisee: 'Installation', quantite: 1, prix_unitaire: 1000 }] });
    idDevis = d.body.data.id_devis;
    await request(app).patch(`/api/devis/${idDevis}/statut`).set(bearer(ADM)).send({ statut: 'envoye' });
    await request(app).patch(`/api/devis/${idDevis}/reponse`).set(bearer(CL)).send({ decision: 'accepte' });
    const a = await request(app).post(`/api/devis/${idDevis}/convertir-facture`).set(bearer(ADM)).send({ type: 'acompte', pourcentage: 30 });
    expect(a.status).toBe(201);
    idAcompte = a.body.data.id_facture;
    const e = await lignes('e.id_facture = :id', { id: idAcompte });
    expect(e.journal).toBe('VEN');
    expect(e.comptes['400']).toEqual({ d: 363, c: 0 });
    expect(e.comptes['46']).toEqual({ d: 0, c: 300 });
    expect(e.comptes['451']).toEqual({ d: 0, c: 63 });
    expect(e.comptes['700']).toBeUndefined();
  });

  test('EC2 note de crédit de 50 € HT sur l\'acompte : 46 D 50 / 451 D 10,50 / 400 C 60,50 (journal NCV)', async () => {
    const l = await request(app).get(`/api/factures/${idAcompte}/lignes`).set(bearer(ADM));
    const idLigne = l.body.data.lignes[0].id_ligne_facture;
    const r = await request(app).post(`/api/factures/${idAcompte}/note-credit`).set(bearer(ADM))
      .send({ motif: 'Acompte trop élevé', lignes: [{ id_ligne_facture: idLigne, montant_ht: 50 }] });
    expect(r.status).toBe(201);
    const e = await lignes('e.id_facture = (SELECT MAX(id_facture) FROM facture WHERE id_facture_corrigee = :id)', { id: idAcompte });
    expect(e.journal).toBe('NCV');
    expect(e.comptes['46']).toEqual({ d: 50, c: 0 });
    expect(e.comptes['451']).toEqual({ d: 10.5, c: 0 });
    expect(e.comptes['400']).toEqual({ d: 0, c: 60.5 });
  });

  test('EC3 facture de solde : la vente entière (1 000 €) passe en 700 et l\'acompte net (250 €) est repris du 46', async () => {
    const s = await request(app).post(`/api/devis/${idDevis}/convertir-facture`).set(bearer(ADM)).send({ type: 'solde' });
    expect(s.status).toBe(201);
    idSolde = s.body.data.id_facture;
    const ht = parseFloat(s.body.data.montant_ht);
    const ttc = parseFloat(s.body.data.montant_ttc);
    const e = await lignes('e.id_facture = :id', { id: idSolde });
    expect(e.comptes['46']).toEqual({ d: 250, c: 0 });
    expect(e.comptes['700']).toEqual({ d: 0, c: Math.round((ht + 250) * 100) / 100 });
    expect(e.comptes['700'].c).toBeCloseTo(1000, 2);
    expect(e.comptes['400'].d).toBeCloseTo(ttc, 2);
    expect(equilibree(e)).toBe(true);
  });

  test('EC4 après le solde, le compte 46 de ce devis est soldé (acompte − note de crédit − reprise = 0)', async () => {
    const [r] = await sequelize.query(
      `SELECT COALESCE(SUM(l.credit - l.debit), 0) AS solde FROM ligne_ecriture l
       JOIN compte_comptable c ON c.id_compte = l.id_compte JOIN ecriture e ON e.id_ecriture = l.id_ecriture
       JOIN facture f ON f.id_facture = e.id_facture
       WHERE c.numero = '46' AND (f.id_devis = :d OR f.id_facture_corrigee = :a)`,
      { replacements: { d: idDevis, a: idAcompte }, type: QueryTypes.SELECT });
    expect(parseFloat(r.solde)).toBeCloseTo(0, 2);
  });
});

describe('Achats : facture et note de crédit d\'achat', () => {
  test('EC5 facture d\'achat de 1 000 € HT : 601 D 1 000 / 411 D 210 / 440 C 1 210 (journal ACH)', async () => {
    const f = await request(app).post('/api/achats/fournisseurs').set(bearer(CPT)).send({ nom: `Fournisseur ${S}` });
    expect(f.status).toBe(201);
    idFournisseur = f.body.data.id_fournisseur;
    const a = await request(app).post('/api/achats').set(bearer(CPT)).send({
      id_fournisseur: idFournisseur, numero_fournisseur: `FA-${S}`, date_facture: '2026-12-10',
      lignes: [{ libelle: 'Câbles et connecteurs', base_ht: 1000, id_taux: idTaux21, pourcentage_deductible: 100 }] });
    expect(a.status).toBe(201);
    idAchat = a.body.data.id_facture_achat;
    const e = await lignes('e.id_facture_achat = :id', { id: idAchat });
    expect(e.journal).toBe('ACH');
    expect(e.comptes['601']).toEqual({ d: 1000, c: 0 });
    expect(e.comptes['411']).toEqual({ d: 210, c: 0 });
    expect(e.comptes['440']).toEqual({ d: 0, c: 1210 });
  });

  test('EC6 note de crédit d\'achat de 200 € HT : 440 D 242 / 601 C 200 / 411 C 42 (journal NCA)', async () => {
    const r = await request(app).post(`/api/achats/${idAchat}/note-credit`).set(bearer(CPT)).send({
      numero_fournisseur: `NC-${S}`, date_facture: '2026-12-12', motif: 'Câbles défectueux renvoyés',
      lignes: [{ libelle: 'Retour câbles', base_ht: 200, id_taux: idTaux21, pourcentage_deductible: 100 }] });
    expect(r.status).toBe(201);
    const e = await lignes('e.id_facture_achat = :id', { id: r.body.data.id_facture_achat });
    expect(e.journal).toBe('NCA');
    expect(e.comptes['440']).toEqual({ d: 242, c: 0 });
    expect(e.comptes['601']).toEqual({ d: 0, c: 200 });
    expect(e.comptes['411']).toEqual({ d: 0, c: 42 });
  });

  test('EC7 note de crédit d\'achat plus grande que le reste de la facture : refus 422', async () => {
    const r = await request(app).post(`/api/achats/${idAchat}/note-credit`).set(bearer(CPT)).send({
      numero_fournisseur: `NC2-${S}`, date_facture: '2026-12-12', motif: 'Trop',
      lignes: [{ libelle: 'Trop', base_ht: 900, id_taux: idTaux21, pourcentage_deductible: 100 }] });
    expect(r.status).toBe(422);
  });

  test('EC8 note de crédit d\'achat sans motif : refus 422', async () => {
    const r = await request(app).post(`/api/achats/${idAchat}/note-credit`).set(bearer(CPT)).send({
      numero_fournisseur: `NC3-${S}`, date_facture: '2026-12-12',
      lignes: [{ libelle: 'X', base_ht: 10, id_taux: idTaux21 }] });
    expect(r.status).toBe(422);
  });
});

describe('Opérations diverses et banque : amortissement et crédit', () => {
  const ecriture = (journal, libelle, l) => request(app).post('/api/ecritures').set(bearer(CPT))
    .send({ date: '2026-12-31', journal, libelle: `${libelle} ${S}`, lignes: l, valider: true });

  test('EC9 amortissement annuel du véhicule : 6302 D 5 000 / 2419 C 5 000 (OD validée)', async () => {
    const r = await ecriture('OD', 'Amortissement camionnette', [
      { compte: '6302', debit: 5000, credit: 0 }, { compte: '2419', debit: 0, credit: 5000 }]);
    expect(r.status).toBe(201);
    expect(r.body.data.statut).toBe('validee');
  });

  test('EC10 crédit reçu de la banque : 550 D 20 000 / 173 C 20 000 (BAN)', async () => {
    const r = await ecriture('BAN', 'Crédit d\'investissement reçu', [
      { compte: '550', debit: 20000, credit: 0 }, { compte: '173', debit: 0, credit: 20000 }]);
    expect(r.status).toBe(201);
  });

  test('EC11 mensualité du crédit : 173 D 400 (capital) + 650 D 60 (intérêts) / 550 C 460', async () => {
    const r = await ecriture('BAN', 'Mensualité du crédit', [
      { compte: '173', debit: 400, credit: 0 }, { compte: '650', debit: 60, credit: 0 },
      { compte: '550', debit: 0, credit: 460 }]);
    expect(r.status).toBe(201);
    const e = await lignes('e.numero = :n', { n: r.body.data.numero });
    expect(equilibree(e)).toBe(true);
  });

  test('EC12 écriture déséquilibrée refusée à la validation : 422', async () => {
    const r = await ecriture('OD', 'Déséquilibrée', [
      { compte: '6302', debit: 100, credit: 0 }, { compte: '2419', debit: 0, credit: 90 }]);
    expect(r.status).toBe(422);
  });

  test('EC13 la balance reste équilibrée et contient les comptes 46, 173 et 650', async () => {
    const r = await request(app).get('/api/comptabilite/balance').set(bearer(CPT));
    expect(r.status).toBe(200);
    const somme = (k) => r.body.data.reduce((t, x) => t + parseFloat(x[k]), 0);
    expect(somme('total_debit')).toBeCloseTo(somme('total_credit'), 2);
    const comptes = r.body.data.map((x) => String(x.numero || x.compte || x.numero_compte));
    for (const c of ['46', '173', '650']) expect(comptes).toContain(c);
  });
});

// ---------------------------------------------------------------------------
// Point 7 du prof : un exercice peut commencer n'importe quel jour (ex. le 27 février)
describe('Exercice à date de début libre', () => {
  const crees = [];
  const jour = (d, n) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
  let debut;
  beforeAll(async () => {
    const r = await request(app).get('/api/comptabilite/exercices').set(bearer(CPT));
    const fin = r.body.data.map((e) => String(e.date_fin).slice(0, 10)).sort().pop();
    debut = jour(fin, 1);                                    // lendemain du dernier exercice
  });
  afterAll(async () => {                                     // on retire les exercices de test (sans écriture)
    for (const id of crees.reverse()) {
      await sequelize.query('DELETE FROM periode WHERE id_exercice = :id', { replacements: { id } });
      await sequelize.query('DELETE FROM exercice WHERE id_exercice = :id', { replacements: { id } });
    }
  });
  const creer = (date_debut, date_fin, token = CPT) =>
    request(app).post('/api/comptabilite/exercices').set(bearer(token)).send({ date_debut, date_fin });

  test('EX1 un exercice qui laisse un trou après le précédent est refusé (422)', async () => {
    const r = await creer(jour(debut, 57), jour(debut, 57 + 364));
    expect(r.status).toBe(422);
    expect(r.body.message).toMatch(/lendemain/);
  });

  test('EX2 premier exercice long : du lendemain du précédent au 26 février de l\'année suivante (201, trimestres créés)', async () => {
    const fin = `${Number(debut.slice(0, 4)) + 1}-02-26`;
    const r = await creer(debut, fin);
    expect(r.status).toBe(201);
    crees.push(r.body.data.id_exercice);
    expect(r.body.data.nb_trimestres).toBeGreaterThanOrEqual(4);
  });

  test('EX3 exercice qui commence le 27 février : 4 trimestres, le 1er du 27/02 au 26/05', async () => {
    const a = Number(debut.slice(0, 4)) + 1;
    const r = await creer(`${a}-02-27`, `${a + 1}-02-26`);
    expect(r.status).toBe(201);
    crees.push(r.body.data.id_exercice);
    expect(r.body.data.nb_trimestres).toBe(4);
    const [t] = await sequelize.query(
      'SELECT date_debut::TEXT AS d, date_fin::TEXT AS f FROM periode WHERE id_exercice = :id ORDER BY date_debut LIMIT 1',
      { replacements: { id: r.body.data.id_exercice }, type: QueryTypes.SELECT });
    expect(t).toEqual({ d: `${a}-02-27`, f: `${a}-05-26` });
    const [p] = await sequelize.query('SELECT fn_periode(CAST(:d AS DATE)) AS id', { replacements: { d: `${a}-03-15` }, type: QueryTypes.SELECT });
    expect(p.id).toBeTruthy();                               // une écriture du 15 mars y trouve sa période
  });

  test('EX4 exercice qui chevauche un exercice existant : refus 422', async () => {
    const a = Number(debut.slice(0, 4)) + 1;
    const r = await creer(`${a}-06-01`, `${a + 1}-05-31`);
    expect(r.status).toBe(422);
  });

  test('EX5 exercice de plus de 24 mois : refus 422 ; l\'admin ne peut pas créer d\'exercice : 403', async () => {
    const r = await creer('2040-01-01', '2042-06-30');
    expect(r.status).toBe(422);
    const r2 = await creer('2040-01-01', '2040-12-31', ADM);
    expect(r2.status).toBe(403);
  });
});

// Le comptable n'a plus accès aux devis : la fiche d'achat lit les taux de TVA par /api/achats/taux
describe('Taux de TVA pour les achats', () => {
  test('AC1 le comptable lit les taux (200) ; une ligne d\'achat sans taux est refusée (422, pas 500)', async () => {
    const r = await request(app).get('/api/achats/taux').set(bearer(CPT));
    expect(r.status).toBe(200);
    expect(r.body.data.map((t) => parseFloat(t.taux))).toEqual(expect.arrayContaining([21, 12, 6]));
    const f = await request(app).get('/api/achats/fournisseurs').set(bearer(CPT));
    const a = await request(app).post('/api/achats').set(bearer(CPT)).send({
      id_fournisseur: f.body.data[0].id_fournisseur, numero_fournisseur: `SANS-TAUX-${S}`, date_facture: '2026-12-01',
      lignes: [{ libelle: 'Sans taux', base_ht: 10, id_taux: '' }]
    });
    expect(a.status).toBe(422);
    expect(a.body.message).toMatch(/taux/i);
  });
});
