/**
 * Écritures demandées par le prof (point 11) : acompte, solde, note de crédit sur acompte,
 * note de crédit d'achat, amortissement et crédit (emprunt).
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
