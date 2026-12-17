/**
 * Tests de l'API comptable : paiement, note de crédit, balance, bilan.
 * Lancer :  npm run test:compta
 * Prérequis : base installée (README) et MODULE_COMPTABLE=1 dans backend/.env.
 * Chaque lancement crée ses propres factures (suffixe S) : les données de démonstration ne sont pas touchées.
 */
process.env.NODE_ENV = 'test';
const request = require('supertest');
const app = require('../src/server');
const { sequelize } = require('../src/config/database');

jest.setTimeout(30000);

const S = Date.now();
const bearer = (t) => ({ Authorization: `Bearer ${t}` });

const connexion = async (email, mot_de_passe) => {
  const r = await request(app).post('/api/auth/login').send({ email, mot_de_passe });
  if (r.status !== 200) throw new Error(`Connexion impossible pour ${email} (${r.status})`);
  return r.body.token;
};

// Un devis de 1 000 € HT, accepté, puis converti en facture
const nouvelleFacture = async (cl, adm, nom) => {
  const d = await request(app).post('/api/devis').set(bearer(cl))
    .send({ notes: nom, lignes: [{ description_personnalisee: 'Panneau', quantite: 1, prix_unitaire: 1000 }] });
  const idDevis = d.body.data.id_devis;
  await request(app).patch(`/api/devis/${idDevis}/statut`).set(bearer(adm)).send({ statut: 'envoye' });   // l'admin envoie
  await request(app).patch(`/api/devis/${idDevis}/reponse`).set(bearer(cl)).send({ decision: 'accepte' }); // le client accepte
  const f = await request(app).post(`/api/devis/${idDevis}/convertir-facture`).set(bearer(adm));
  return f.body.data.id_facture;
};

let ADM, CPT, CL, F1, F2;

const facture = async (id) => {
  const r = await request(app).get('/api/factures').set(bearer(ADM));
  return r.body.data.find((f) => f.id_facture === id);
};
const reste = async (id) => parseFloat((await facture(id)).montant_restant);

beforeAll(async () => {
  ADM = await connexion('admin@omc.be', 'admin123');
  CPT = await connexion('comptable@omc.be', 'Comptable123!');
  const email = `compta.${S}@test.be`;
  const inscr = await request(app).post('/api/auth/register')
    .send({ nom: 'Test', prenom: 'Compta', email, mot_de_passe: 'Client1234!', adresse: 'Rue du Test 1', ville: 'Bruxelles', code_postal: '1000' });
  CL = inscr.body.token;
  F1 = await nouvelleFacture(CL, ADM, 'Facture pour les paiements');
  F2 = await nouvelleFacture(CL, ADM, 'Facture pour la note de crédit');
});

afterAll(async () => {
  await sequelize.close();
});

describe('Paiement reçu', () => {
  test('P1 paiement partiel : 201, écriture créée, reste à payer diminué', async () => {
    const avant = await reste(F1);
    const r = await request(app).post(`/api/factures/${F1}/paiement`).set(bearer(ADM))
      .send({ date: '2027-01-15', montant: 400, mode: 'virement', reference: `T-${S}-1` });
    expect(r.status).toBe(201);
    expect(r.body.data.numero_ecriture).toBeTruthy();
    expect(await reste(F1)).toBeCloseTo(avant - 400, 2);
  });

  test('P2 paiement supérieur au reste à payer : refus 422, reste inchangé', async () => {
    const avant = await reste(F1);
    const r = await request(app).post(`/api/factures/${F1}/paiement`).set(bearer(ADM))
      .send({ date: '2027-01-16', montant: 100000, mode: 'virement', reference: `T-${S}-2` });
    expect(r.status).toBe(422);
    expect(await reste(F1)).toBeCloseTo(avant, 2);
  });

  test('P3 montant nul : refus 422', async () => {
    const r = await request(app).post(`/api/factures/${F1}/paiement`).set(bearer(ADM))
      .send({ date: '2027-01-16', montant: 0, mode: 'virement', reference: `T-${S}-3` });
    expect(r.status).toBe(422);
  });

  test('P4 date absente : refus 422', async () => {
    const r = await request(app).post(`/api/factures/${F1}/paiement`).set(bearer(ADM))
      .send({ montant: 10, mode: 'virement', reference: `T-${S}-4` });
    expect(r.status).toBe(422);
  });

  test('P5 le client ne peut pas enregistrer un paiement : 403', async () => {
    const r = await request(app).post(`/api/factures/${F1}/paiement`).set(bearer(CL))
      .send({ date: '2027-01-16', montant: 10, mode: 'virement', reference: `T-${S}-5` });
    expect(r.status).toBe(403);
  });

  test('P5b le comptable ne peut plus enregistrer un paiement (demande du prof) : 403', async () => {
    const r = await request(app).post(`/api/factures/${F1}/paiement`).set(bearer(CPT))
      .send({ date: '2027-01-16', montant: 10, mode: 'virement', reference: `T-${S}-5b` });
    expect(r.status).toBe(403);
  });

  test('P6 paiement du solde : facture payée, reste à 0', async () => {
    const solde = await reste(F1);
    const r = await request(app).post(`/api/factures/${F1}/paiement`).set(bearer(ADM))
      .send({ date: '2027-01-20', montant: solde, mode: 'virement', reference: `T-${S}-6` });
    expect(r.status).toBe(201);
    const f = await facture(F1);
    expect(f.statut_paiement).toBe('payee');
    expect(parseFloat(f.montant_restant)).toBeCloseTo(0, 2);
  });
});

describe('Note de crédit', () => {
  let idLigne;

  test('N0 lire la ligne de la facture', async () => {
    const r = await request(app).get(`/api/factures/${F2}/lignes`).set(bearer(ADM));
    expect(r.status).toBe(200);
    idLigne = r.body.data.lignes[0].id_ligne_facture;
    expect(idLigne).toBeTruthy();
  });

  test('N1 note de 100 € HT : 201, numéro NC-…, comptabilisée, reste diminué de 121 € TVAC', async () => {
    const avant = await reste(F2);
    const r = await request(app).post(`/api/factures/${F2}/note-credit`).set(bearer(ADM))
      .send({ motif: 'Test geste commercial', lignes: [{ id_ligne_facture: idLigne, montant_ht: 100 }] });
    expect(r.status).toBe(201);
    expect(r.body.message).toMatch(/NC-\d{4}-\d{3}/);
    expect(r.body.message).toMatch(/comptabilisée/);
    expect(await reste(F2)).toBeCloseTo(avant - 121, 2);
  });

  test('N2 crédit supérieur au montant de la ligne : refus 422', async () => {
    const r = await request(app).post(`/api/factures/${F2}/note-credit`).set(bearer(ADM))
      .send({ motif: 'Trop', lignes: [{ id_ligne_facture: idLigne, montant_ht: 5000 }] });
    expect(r.status).toBe(422);
  });

  test('N3 motif absent : refus 422', async () => {
    const r = await request(app).post(`/api/factures/${F2}/note-credit`).set(bearer(ADM))
      .send({ lignes: [{ id_ligne_facture: idLigne, montant_ht: 10 }] });
    expect(r.status).toBe(422);
  });

  test('N4 aucun montant : refus 422', async () => {
    const r = await request(app).post(`/api/factures/${F2}/note-credit`).set(bearer(ADM))
      .send({ motif: 'Rien', lignes: [] });
    expect(r.status).toBe(422);
  });

  test('N5 le client ne peut pas créer de note de crédit : 403', async () => {
    const r = await request(app).post(`/api/factures/${F2}/note-credit`).set(bearer(CL))
      .send({ motif: 'Non', lignes: [{ id_ligne_facture: idLigne, montant_ht: 10 }] });
    expect(r.status).toBe(403);
  });
});

describe('Balance et bilan', () => {
  test('B1 la balance est équilibrée : total des débits = total des crédits', async () => {
    const r = await request(app).get('/api/comptabilite/balance').set(bearer(CPT));
    expect(r.status).toBe(200);
    expect(r.body.data.length).toBeGreaterThan(0);
    const somme = (k) => r.body.data.reduce((s, l) => s + parseFloat(l[k]), 0);
    expect(somme('total_debit')).toBeCloseTo(somme('total_credit'), 2);
  });

  test('B2 le client ne voit pas la balance : 403', async () => {
    const r = await request(app).get('/api/comptabilite/balance').set(bearer(CL));
    expect(r.status).toBe(403);
  });

  test('B3 bilan à la fin du premier exercice : 200', async () => {
    const ex = await request(app).get('/api/comptabilite/exercices').set(bearer(CPT));
    expect(ex.status).toBe(200);
    const e = ex.body.data[0];
    const r = await request(app)
      .get(`/api/comptabilite/bilan?exercice=${e.id_exercice}&date=${String(e.date_fin).slice(0, 10)}`)
      .set(bearer(CPT));
    expect(r.status).toBe(200);
    expect(r.body.data).toBeTruthy();
  });

  test('B4 bilan sans paramètres : 400', async () => {
    const r = await request(app).get('/api/comptabilite/bilan').set(bearer(CPT));
    expect(r.status).toBe(400);
  });

  test('B5 bilan avec une date impossible : 400', async () => {
    const r = await request(app).get('/api/comptabilite/bilan?exercice=1&date=2027-02-30').set(bearer(CPT));
    expect(r.status).toBe(400);
  });

  test('B6 bilan d\'un exercice qui n\'existe pas : 404 « Exercice introuvable »', async () => {
    const r = await request(app).get('/api/comptabilite/bilan?exercice=999999&date=2027-12-31').set(bearer(CPT));
    expect(r.status).toBe(404);
    expect(r.body.message).toBe('Exercice introuvable');
  });

  test('B7 états d\'un exercice qui n\'existe pas : 404 « Exercice introuvable »', async () => {
    const r = await request(app).get('/api/comptabilite/etats?exercice=999999&date=2027-12-31').set(bearer(CPT));
    expect(r.status).toBe(404);
    expect(r.body.message).toBe('Exercice introuvable');
  });
});

// B.4.2 - Tests API du compte de résultats
// Darwin Cole - Partie 4
// Référence : scénario du professeur sur la base de test neuve.
// Les acomptes et leurs notes de crédit passent par le compte 46.

describe('Compte de résultats', () => {

  const route = '/api/comptabilite/resultat';

  const verifierResultat = async (
    du, au, produits, charges, resultat
  ) => {
    const r = await request(app)
      .get(route)
      .query({ du, au })
      .set(bearer(CPT));

    expect(r.status).toBe(200);
    expect(r.body.success).toBe(true);
    expect(r.body.data).toBeTruthy();

    const d = r.body.data;

    expect(String(d.date_debut).slice(0, 10)).toBe(du);
    expect(String(d.date_fin).slice(0, 10)).toBe(au);

    expect(parseFloat(d.total_produits))
      .toBeCloseTo(produits, 2);

    expect(parseFloat(d.total_charges))
      .toBeCloseTo(charges, 2);

    expect(parseFloat(d.resultat))
      .toBeCloseTo(resultat, 2);
  };

  test('R1 septembre 2026 : résultat de -200 EUR', async () => {
    await verifierResultat(
      '2026-09-01', '2026-09-30', 0, 200, -200
    );
  });

  test('R2 octobre 2026 : résultat nul', async () => {
    await verifierResultat(
      '2026-10-01', '2026-10-31', 0, 0, 0
    );
  });

  test('R3 année 2026 : résultat conforme aux écritures validées', async () => {
    const [lignes] = await sequelize.query(`
        SELECT c.type, l.debit, l.credit
        FROM ecriture e
        JOIN ligne_ecriture l ON l.id_ecriture = e.id_ecriture
        JOIN compte_comptable c ON c.id_compte = l.id_compte
        WHERE e.date_ecriture BETWEEN '2026-01-01' AND '2026-12-31'
        AND e.statut = 'validee'
    `);

    let produits = 0;
    let charges = 0;

    for (const ligne of lignes) {
      const debit = Number(ligne.debit);
      const credit = Number(ligne.credit);

      if (ligne.type === 'produit') {
        produits += credit - debit;
      }

      if (ligne.type === 'charge') {
        charges += debit - credit;
      }
    }

    await verifierResultat(
      '2026-01-01',
      '2026-12-31',
      produits,
      charges,
      produits - charges
    );
  });

  test('R4 janvier 2026 : période sans écriture', async () => {
    await verifierResultat(
      '2026-01-01', '2026-01-31', 0, 0, 0
    );
  });

  test('R5 dates inversées : refus 422', async () => {
    const r = await request(app)
      .get(route)
      .query({
        du: '2026-09-30',
        au: '2026-09-01'
      })
      .set(bearer(CPT));

    expect(r.status).toBe(422);
    expect(r.body.success).toBe(false);
    expect(r.body.message)
      .toBe('Veuillez indiquer une periode valide.');
  });

  test('R6 date inexistante : refus 422', async () => {
    const r = await request(app)
      .get(route)
      .query({
        du: '2026-02-30',
        au: '2026-03-31'
      })
      .set(bearer(CPT));

    expect(r.status).toBe(422);
    expect(r.body.success).toBe(false);
    expect(r.body.message)
      .toBe('Veuillez indiquer une periode valide.');
  });

  test('R7 date manquante : refus 422', async () => {
    const r = await request(app)
      .get(route)
      .query({ du: '2026-09-01' })
      .set(bearer(CPT));

    expect(r.status).toBe(422);
    expect(r.body.success).toBe(false);
    expect(r.body.message)
      .toBe('Veuillez indiquer une periode valide.');
  });

  test('R8 sans authentification : refus 401', async () => {
    const r = await request(app)
      .get(route)
      .query({
        du: '2026-09-01',
        au: '2026-09-30'
      });

    expect(r.status).toBe(401);
  });

  test('R9 client non autorisé : refus 403', async () => {
    const r = await request(app)
      .get(route)
      .query({
        du: '2026-09-01',
        au: '2026-09-30'
      })
      .set(bearer(CL));

    expect(r.status).toBe(403);
  });
});
describe('Grand livre inter-exercices', () => {

  test('GL1 : report des soldes clients et fournisseurs de 2026', async () => {
    const r = await request(app)
      .get('/api/comptabilite/etats')
      .query({
        exercice: 2,
        date: '2027-01-31',
        du: '2027-01-01'
      })
      .set(bearer(CPT));

    expect(r.status).toBe(200);

    const [attendus] = await sequelize.query(`
      SELECT c.numero AS numero_compte,
             SUM(l.debit - l.credit) AS solde
      FROM ecriture e
      JOIN ligne_ecriture l
        ON l.id_ecriture = e.id_ecriture
      JOIN compte_comptable c
        ON c.id_compte = l.id_compte
      WHERE e.statut = 'validee'
        AND e.date_ecriture < '2027-01-01'
        AND c.numero IN ('400', '440')
      GROUP BY c.numero
    `);

    expect(attendus).toHaveLength(2);

    for (const attendu of attendus) {
      const compte = r.body.data.comptesGrandLivre.find(
        c => c.numero_compte === attendu.numero_compte
      );

      expect(compte).toBeDefined();
      expect(Number(compte.solde_ouverture))
        .toBeCloseTo(Number(attendu.solde), 2);
    }
  });

  test('GL2 : les charges et produits repartent de zero en 2027', async () => {
    const r = await request(app)
      .get('/api/comptabilite/etats')
      .query({
        exercice: 2,
        date: '2027-12-31',
        du: '2027-01-01'
      })
      .set(bearer(CPT));

    expect(r.status).toBe(200);

    for (const numero of ['601', '700']) {
      const compte = r.body.data.comptesGrandLivre.find(
        c => c.numero_compte === numero
      );

      expect(compte).toBeDefined();
      expect(Number(compte.solde_ouverture)).toBe(0);
    }
  });


  test('GL3 : report des charges precedant une periode du meme exercice', async () => {
    const r = await request(app)
      .get('/api/comptabilite/etats')
      .query({
        exercice: 1,
        date: '2026-10-31',
        du: '2026-10-01'
      })
      .set(bearer(CPT));

    expect(r.status).toBe(200);

    const compte = r.body.data.comptesGrandLivre.find(
      c => c.numero_compte === '601'
    );

    expect(compte).toBeDefined();
    expect(Number(compte.solde_ouverture))
      .toBeCloseTo(200, 2);
  });

  test('GL4 : date de debut inexistante refusee', async () => {
    const r = await request(app)
      .get('/api/comptabilite/etats')
      .query({
        exercice: 2,
        date: '2027-03-31',
        du: '2027-02-30'
      })
      .set(bearer(CPT));

    expect(r.status).toBe(400);
  });

  test('GL5 : periode hors exercice refusee', async () => {
    const r = await request(app)
      .get('/api/comptabilite/etats')
      .query({
        exercice: 2,
        date: '2027-01-31',
        du: '2026-12-01'
      })
      .set(bearer(CPT));

    expect(r.status).toBe(400);
  });

});