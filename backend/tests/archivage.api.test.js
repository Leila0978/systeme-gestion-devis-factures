/**
 * Point 2 (demande du prof) : archivage des factures et des notes de crédit.
 * À l'émission, le PDF et le XML exacts sont gardés avec leur empreinte SHA-256 ;
 * le PDF téléchargé ne change plus, même si on modifie le client ensuite.
 * Lancer :  npm run test:archivage
 * Prérequis : base installée (install-mac.sh), avec database/migrations/archivage_factures.sql.
 * Chaque lancement crée ses propres clients et factures (suffixe S) : les données de démo ne sont pas touchées.
 */
process.env.NODE_ENV = 'test';
const crypto = require('crypto');
const request = require('supertest');
const { QueryTypes } = require('sequelize');
const app = require('../src/server');
const { sequelize } = require('../src/config/database');

jest.setTimeout(30000);

const S = Date.now();
const bearer = (t) => ({ Authorization: `Bearer ${t}` });
const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');
const TVA_VALIDE = 'BE0412345614';

const connexion = async (email, mot_de_passe) => {
  const r = await request(app).post('/api/auth/login').send({ email, mot_de_passe });
  if (r.status !== 200) throw new Error(`Connexion impossible pour ${email} (${r.status})`);
  return r.body.token;
};
const inscription = async (donnees) => (await request(app).post('/api/auth/register').send({
  nom: 'Archive', mot_de_passe: 'Client1234!', adresse: 'Rue du Test 1', ville: 'Bruxelles', code_postal: '1000', ...donnees,
})).body.token;

// Devis demandé par le client, envoyé par l'admin, accepté par le client, puis facturé
const nouvelleFacture = async (cl, adm, nom) => {
  const d = await request(app).post('/api/devis').set(bearer(cl))
    .send({ notes: nom, lignes: [{ description_personnalisee: 'Panneau', quantite: 1, prix_unitaire: 1000 }] });
  const idDevis = d.body.data.id_devis;
  await request(app).patch(`/api/devis/${idDevis}/statut`).set(bearer(adm)).send({ statut: 'envoye' });
  await request(app).patch(`/api/devis/${idDevis}/reponse`).set(bearer(cl)).send({ decision: 'accepte' });
  const f = await request(app).post(`/api/devis/${idDevis}/convertir-facture`).set(bearer(adm));
  if (f.status !== 201) throw new Error(`Facture non émise (${f.status}) : ${f.body.message}`);
  return f.body.data.id_facture;
};

// PDF téléchargé comme le fait l'écran (octets bruts)
const telecharger = (id, token) => request(app).get(`/api/factures/${id}/pdf`).set(bearer(token))
  .buffer(true).parse((res, cb) => { const m = []; res.on('data', (c) => m.push(c)); res.on('end', () => cb(null, Buffer.concat(m))); });

const sql = (requete, replacements = {}) => sequelize.query(requete, { replacements, type: QueryTypes.SELECT });

let ADM, CL, CL_PRO, AUTRE, F1, F_PRO;

beforeAll(async () => {
  ADM = await connexion('admin@omc.be', 'admin123');
  CL = await inscription({ prenom: 'Particulier', email: `archive.${S}@test.be`, type_client: 'particulier' });
  CL_PRO = await inscription({ prenom: 'Pro', email: `archive.pro.${S}@test.be`, type_client: 'professionnel', numero_tva: TVA_VALIDE });
  AUTRE = await inscription({ prenom: 'Autre', email: `archive.autre.${S}@test.be`, type_client: 'particulier' });
  F1 = await nouvelleFacture(CL, ADM, 'Archivage particulier');
  F_PRO = await nouvelleFacture(CL_PRO, ADM, 'Archivage professionnel');
});

afterAll(async () => {
  await sequelize.close();
});

describe('Archivage à l\'émission', () => {
  test('A1 la facture est archivée dès son émission : PDF + empreinte SHA-256, intacte', async () => {
    const r = await request(app).get(`/api/factures/${F1}/archive`).set(bearer(ADM));
    expect(r.status).toBe(200);
    expect(r.body.data.archivee).toBe(true);
    expect(r.body.data.pdf_sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(r.body.data.intacte).toBe(true);
  });

  test('A2 client particulier : pas de XML archivé (pas de PEPPOL)', async () => {
    const r = await request(app).get(`/api/factures/${F1}/archive`).set(bearer(ADM));
    expect(r.body.data.xml_sha256).toBeNull();
    expect(r.body.data.xml_intact).toBeNull();
  });

  test('A3 client professionnel : le XML UBL est archivé avec son empreinte', async () => {
    const r = await request(app).get(`/api/factures/${F_PRO}/archive`).set(bearer(ADM));
    expect(r.body.data.archivee).toBe(true);
    expect(r.body.data.xml_sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(r.body.data.xml_intact).toBe(true);
    const [a] = await sql('SELECT xml FROM archive_facture WHERE id_facture = :id', { id: F_PRO });
    expect(a.xml).toMatch(/<Invoice/);
  });
});

describe('Téléchargement depuis l\'archive', () => {
  test('A4 deux téléchargements donnent exactement le même PDF, celui de l\'archive', async () => {
    const r1 = await telecharger(F1, ADM);
    const r2 = await telecharger(F1, ADM);
    expect(r1.status).toBe(200);
    expect(Buffer.compare(r1.body, r2.body)).toBe(0);
    const [a] = await sql('SELECT pdf_sha256 FROM archive_facture WHERE id_facture = :id', { id: F1 });
    expect(sha256(r1.body)).toBe(a.pdf_sha256);
    expect(r1.headers['x-empreinte-sha256']).toBe(a.pdf_sha256);
  });

  test('A5 changer le nom du client ne change PAS la facture déjà émise', async () => {
    const avant = (await telecharger(F1, ADM)).body;
    await sequelize.query(
      `UPDATE client SET nom = 'Nom changé après émission'
       WHERE id_client = (SELECT id_client FROM facture WHERE id_facture = :id)`, { replacements: { id: F1 } });
    const apres = (await telecharger(F1, ADM)).body;
    expect(Buffer.compare(avant, apres)).toBe(0);
  });

  test('A6 le client télécharge sa facture archivée ; un autre client est refusé (403)', async () => {
    expect((await telecharger(F1, CL)).status).toBe(200);
    expect((await telecharger(F1, AUTRE)).status).toBe(403);
    expect((await request(app).get(`/api/factures/${F1}/archive`).set(bearer(AUTRE))).status).toBe(403);
  });
});

describe('Une archive ne se modifie pas', () => {
  test('A7 modifier ou supprimer une archive est refusé par la base (trigger)', async () => {
    await expect(sequelize.query('UPDATE archive_facture SET pdf_sha256 = repeat(\'0\', 64) WHERE id_facture = :id',
      { replacements: { id: F1 } })).rejects.toThrow(/ARC/);
    await expect(sequelize.query('DELETE FROM archive_facture WHERE id_facture = :id',
      { replacements: { id: F1 } })).rejects.toThrow(/ARC/);
  });

  test('A8 si le PDF archivé était modifié quand même, la vérification le détecte (empreinte différente)', async () => {
    // On contourne le trigger exprès pour simuler une falsification, puis on remet le PDF d'origine
    const [orig] = await sql('SELECT pdf FROM archive_facture WHERE id_facture = :id', { id: F1 });
    await sequelize.query('ALTER TABLE archive_facture DISABLE TRIGGER trg_archive_facture_figee');
    try {
      await sequelize.query('UPDATE archive_facture SET pdf = $1 WHERE id_facture = $2', { bind: [Buffer.from('faux PDF'), F1] });
      const r = await request(app).get(`/api/factures/${F1}/archive`).set(bearer(ADM));
      expect(r.body.data.pdf_intact).toBe(false);
      expect(r.body.data.intacte).toBe(false);
    } finally {
      await sequelize.query('UPDATE archive_facture SET pdf = $1 WHERE id_facture = $2', { bind: [orig.pdf, F1] });
      await sequelize.query('ALTER TABLE archive_facture ENABLE TRIGGER trg_archive_facture_figee');
    }
    const r = await request(app).get(`/api/factures/${F1}/archive`).set(bearer(ADM));
    expect(r.body.data.intacte).toBe(true);
  });
});

describe('Notes de crédit et anciennes factures', () => {
  test('A9 la note de crédit est archivée dès son émission', async () => {
    const l = await request(app).get(`/api/factures/${F1}/lignes`).set(bearer(ADM));
    const idLigne = l.body.data.lignes[0].id_ligne_facture;
    const n = await request(app).post(`/api/factures/${F1}/note-credit`).set(bearer(ADM))
      .send({ motif: 'Test archivage', lignes: [{ id_ligne_facture: idLigne, montant_ht: 100 }] });
    expect(n.status).toBe(201);
    const r = await request(app).get(`/api/factures/${n.body.data.id_facture}/archive`).set(bearer(ADM));
    expect(r.body.data.archivee).toBe(true);
    expect(r.body.data.intacte).toBe(true);
  });

  test('A10 une facture émise avant l\'archivage est archivée à son premier téléchargement', async () => {
    // Facture des données de démo, sans archive
    const [f] = await sql(
      `SELECT f.id_facture FROM facture f
       WHERE f.statut_document = 'emise'
         AND NOT EXISTS (SELECT 1 FROM archive_facture a WHERE a.id_facture = f.id_facture)
       ORDER BY f.id_facture LIMIT 1`);
    if (!f) return;   // toutes déjà archivées (tests relancés) : rien à vérifier
    expect((await request(app).get(`/api/factures/${f.id_facture}/archive`).set(bearer(ADM))).body.data.archivee).toBe(false);
    expect((await telecharger(f.id_facture, ADM)).status).toBe(200);
    expect((await request(app).get(`/api/factures/${f.id_facture}/archive`).set(bearer(ADM))).body.data.archivee).toBe(true);
  });

  test('A11 montant changé dans la base (triggers coupés) : la liste le signale, le PDF reste celui de l\'émission', async () => {
    const avant = await telecharger(F1, ADM);
    const [f] = await sql('SELECT montant_ttc FROM facture WHERE id_facture = :id', { id: F1 });
    const modifier = (ttc) => sequelize.query(
      `SET session_replication_role = replica;
       UPDATE facture SET montant_ttc = ${Number(ttc)} WHERE id_facture = ${Number(F1)};
       SET session_replication_role = DEFAULT;`);
    await modifier(940);
    try {
      const liste = await request(app).get('/api/factures').set(bearer(ADM));
      expect(liste.body.data.find((x) => x.id_facture === F1).integrite).toBe('alerte');
      const apres = await telecharger(F1, ADM);
      expect(sha256(apres.body)).toBe(sha256(avant.body));   // toujours le PDF archivé
    } finally {
      await modifier(f.montant_ttc);                         // on remet la base en état
    }
    const liste = await request(app).get('/api/factures').set(bearer(ADM));
    expect(liste.body.data.find((x) => x.id_facture === F1).integrite).toBe('ok');
  });
});
