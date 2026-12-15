/**
 * Le PDF et le XML d'une facture doivent concorder (remarque du prof).
 * ---------------------------------------------------------------------
 * On crée de vrais devis (2 à 4 lignes, taux 21 / 12 / 6 % mélangés, montants « difficiles »),
 * on les facture (facture complète, ou acompte puis solde) et on fait des notes de crédit.
 * Pour chaque document émis, on compare :
 *   - ce que le PDF affiche (Total HT, chaque ligne de TVA, Total TVAC),
 *   - le XML PEPPOL (TaxExclusiveAmount, TaxSubtotal par taux, TaxAmount, TaxInclusiveAmount),
 *   - les montants enregistrés en base.
 * Le texte du PDF est relevé au moment où il est dessiné (pdfkit), sans outil externe.
 * Lancer : npm run test:concordance
 */
const request = require('supertest');
const PDFDocument = require('pdfkit');
const { QueryTypes } = require('sequelize');
const app = require('../src/server');
const { sequelize } = require('../src/config/database');
const { pdfFacture } = require('../src/utils/pdfFacture');
const { lireFacture, lireVendeur } = require('../src/peppol/lecture');
const { genererUbl } = require('../src/peppol/ubl');
const pool = require('../src/peppol/db');

jest.setTimeout(180000);

const S = Date.now();
const bearer = (t) => ({ Authorization: `Bearer ${t}` });
const connexion = async (email, mot_de_passe) => {
  const r = await request(app).post('/api/auth/login').send({ email, mot_de_passe });
  return r.body.token || r.body.data?.token;
};
// Générateur pseudo-aléatoire à graine fixe : les mêmes montants à chaque lancement
let graine = 20261215;
const hasard = () => (graine = (graine * 16807) % 2147483647) / 2147483647;
const centimes = (v) => Math.round(parseFloat(v) * 100);
const lireMontant = (s) => centimes(String(s).replace(/[\s  €]/g, '').replace(/\./g, '').replace(',', '.'));

// Texte dessiné dans le PDF, dans l'ordre
async function texteDuPdf(idFacture) {
  const textes = [];
  const original = PDFDocument.prototype.text;
  PDFDocument.prototype.text = function (t, ...reste) {
    if (typeof t === 'string' || typeof t === 'number') textes.push(String(t));
    return original.call(this, t, ...reste);
  };
  try { await pdfFacture(idFacture); } finally { PDFDocument.prototype.text = original; }
  return textes;
}

// Totaux du PDF : le montant suit toujours son libellé
function totauxDuPdf(textes) {
  const valeurApres = (i) => lireMontant(textes[i + 1]);
  const r = { ht: null, tva: [], ttc: null };
  textes.forEach((t, i) => {
    if (t === 'Total HT') r.ht = valeurApres(i);
    else if (/^TVA \d[\d,]* ?%/.test(t) && /€\s*$/.test(textes[i + 1] || '')) r.tva.push(Math.abs(valeurApres(i)));
    else if (t === 'Total TVAC' || t === 'Montant crédité TVAC') r.ttc = Math.abs(valeurApres(i));
  });
  return r;
}

function totauxDuXml(xml) {
  const champ = (balise) => {
    const m = xml.match(new RegExp(`<cbc:${balise}[^>]*>([^<]+)<`));
    return m ? centimes(m[1]) : null;
  };
  const sousTotaux = [...xml.matchAll(/<cac:TaxSubtotal>[\s\S]*?<cbc:TaxAmount[^>]*>([^<]+)</g)].map((m) => Math.abs(centimes(m[1])));
  return { ht: Math.abs(champ('TaxExclusiveAmount')), tva: Math.abs(champ('TaxAmount')), ttc: Math.abs(champ('TaxInclusiveAmount')), sousTotaux };
}

let ADM, CL, idClient;
const documents = [];
const devisCrees = [];

beforeAll(async () => {
  ADM = await connexion('admin@omc.be', 'admin123');
  const email = `concordance.${S}@test.be`;
  const r = await request(app).post('/api/auth/register').send({
    nom: 'Concordance', prenom: 'Pro', mot_de_passe: 'Client1234!', adresse: 'Rue du Test 1', ville: 'Bruxelles',
    code_postal: '1000', email, type_client: 'professionnel', numero_tva: 'BE0412345614'
  });
  expect(r.status).toBe(201);
  CL = await connexion(email, 'Client1234!');
  [{ id_client: idClient }] = await sequelize.query('SELECT id_client FROM client WHERE email = :email',
    { replacements: { email }, type: QueryTypes.SELECT });
  const taux = (await request(app).get('/api/devis/taux').set(bearer(ADM))).body.data
    .filter((t) => [21, 12, 6].includes(parseFloat(t.taux))).map((t) => t.id_taux);

  for (let i = 0; i < 24; i++) {
    const lignes = Array.from({ length: 2 + Math.floor(hasard() * 3) }, (_, k) => ({
      description_personnalisee: `Ligne ${k + 1}`, quantite: 1 + Math.floor(hasard() * 7),
      prix_unitaire: Math.round(hasard() * 90000 + 1) / 100
    }));
    const d = await request(app).post('/api/devis').set(bearer(CL)).send({ notes: `Concordance ${i}`, lignes });
    expect(d.status).toBe(201);
    const id = d.body.data.id_devis;
    const devis = (await request(app).get(`/api/devis/${id}`).set(bearer(ADM))).body.data;
    for (const l of devis.LigneDevis) {
      await request(app).patch(`/api/devis/${id}/lignes/${l.id_ligne_devis}/taux`).set(bearer(ADM))
        .send({ id_taux: taux[Math.floor(hasard() * taux.length)] });
    }
    await request(app).patch(`/api/devis/${id}/statut`).set(bearer(ADM)).send({ statut: 'envoye' });
    await request(app).patch(`/api/devis/${id}/reponse`).set(bearer(CL)).send({ decision: 'accepte' });
    let derniere;
    if (i % 2 === 0) {
      derniere = await request(app).post(`/api/devis/${id}/convertir-facture`).set(bearer(ADM));
      expect(derniere.status).toBe(201);
    } else {
      const pct = [10, 25, 30, 33, 40, 50][Math.floor(hasard() * 6)];
      const a = await request(app).post(`/api/devis/${id}/convertir-facture`).set(bearer(ADM)).send({ type: 'acompte', pourcentage: pct });
      expect(a.status).toBe(201);
      if (i % 3 === 0) {   // facture d'avancement entre l'acompte et le solde
        const av = await request(app).post(`/api/devis/${id}/convertir-facture`).set(bearer(ADM)).send({ type: 'avancement', pourcentage: 35 });
        expect(av.status).toBe(201);
      }
      derniere = await request(app).post(`/api/devis/${id}/convertir-facture`).set(bearer(ADM)).send({ type: 'solde' });
      expect(derniere.status).toBe(201);
    }
    devisCrees.push({ id, ttc: d.body.data.montant_ttc });
    if (i % 4 === 0) {   // note de crédit d'un tiers de chaque ligne
      const idF = derniere.body.data.id_facture;
      const lf = await sequelize.query('SELECT id_ligne_facture, total_ligne FROM ligne_facture WHERE id_facture = :id',
        { replacements: { id: idF }, type: QueryTypes.SELECT });
      const nc = await request(app).post(`/api/factures/${idF}/note-credit`).set(bearer(ADM)).send({
        motif: 'Concordance PDF / XML',
        lignes: lf.map((l) => ({ id_ligne_facture: l.id_ligne_facture, montant_ht: Math.round(parseFloat(l.total_ligne) * 100 / 3) / 100 }))
      });
      expect(nc.status).toBe(201);
    }
  }
  documents.push(...await sequelize.query(
    `SELECT f.id_facture, f.numero_facture, f.montant_ht, f.montant_tva, f.montant_ttc,
            (SELECT COUNT(DISTINCT l.id_taux) FROM ligne_facture l WHERE l.id_facture = f.id_facture) AS nb_taux
     FROM facture f WHERE f.id_client = :id AND f.statut_document = 'emise' ORDER BY f.id_facture`,
    { replacements: { id: idClient }, type: QueryTypes.SELECT }));
});

describe('Le PDF et le XML concordent', () => {
  test('CO1 le jeu de test couvre factures, acomptes, soldes, notes de crédit et plusieurs taux', () => {
    expect(documents.length).toBeGreaterThanOrEqual(40);
    expect(documents.filter((d) => Number(d.nb_taux) > 1).length).toBeGreaterThanOrEqual(10);
    expect(documents.filter((d) => /^NC-/.test(d.numero_facture)).length).toBeGreaterThanOrEqual(5);
  });

  test('CO4 pour chaque devis, acompte + avancement + solde = devis au centime (avant notes de crédit)', async () => {
    const ecarts = [];
    for (const d of devisCrees) {
      const [r] = await sequelize.query(
        `SELECT dv.montant_ttc AS devis, SUM(f.montant_ttc) AS facture FROM devis dv JOIN facture f ON f.id_devis = dv.id_devis
         WHERE dv.id_devis = :id AND f.type_document = 'facture' AND f.statut_document = 'emise' GROUP BY dv.montant_ttc`,
        { replacements: { id: d.id }, type: QueryTypes.SELECT });
      if (centimes(r.devis) !== centimes(r.facture)) ecarts.push(`devis ${d.id} : ${r.devis} ≠ ${r.facture}`);
    }
    expect(ecarts).toEqual([]);
  });

  test('CO2 le PDF affiche les montants de la base (HT, somme des TVA, TVAC)', async () => {
    const ecarts = [];
    for (const d of documents) {
      const p = totauxDuPdf(await texteDuPdf(d.id_facture));
      const tva = p.tva.reduce((a, x) => a + x, 0);
      if (p.ht !== Math.abs(centimes(d.montant_ht)) || tva !== Math.abs(centimes(d.montant_tva)) || p.ttc !== Math.abs(centimes(d.montant_ttc))) {
        ecarts.push(`${d.numero_facture} : PDF ${p.ht}/${tva}/${p.ttc}, base ${d.montant_ht}/${d.montant_tva}/${d.montant_ttc}`);
      }
    }
    expect(ecarts).toEqual([]);
  });

  test('CO3 le XML a les mêmes totaux et la même TVA par taux que le PDF', async () => {
    const vendeur = await lireVendeur(pool);
    const ecarts = [];
    for (const d of documents) {
      const x = totauxDuXml(genererUbl(await lireFacture(pool, d.id_facture), vendeur));
      const p = totauxDuPdf(await texteDuPdf(d.id_facture));
      const tri = (l) => [...l].sort((a, b) => a - b).join('|');
      if (x.ht !== p.ht || x.ttc !== p.ttc || x.tva !== p.tva.reduce((a, v) => a + v, 0) || tri(x.sousTotaux) !== tri(p.tva)) {
        ecarts.push(`${d.numero_facture} : XML ${x.ht}/[${tri(x.sousTotaux)}]/${x.ttc}, PDF ${p.ht}/[${tri(p.tva)}]/${p.ttc}`);
      }
    }
    expect(ecarts).toEqual([]);
  });
});
