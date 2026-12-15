/**
 * Étape 3 — Partie 1 (B.1) : rôle Comptable et matrice des permissions
 * 27 tests d'accès (B.1.1, B.1.2, TC-07a à j, TC-14a à c).
 * Lancer :  npm run test:b1     → résultats aussi écrits dans tests/resultats-b1.json
 * Prérequis : base migrée avec database/migrations/b1_roles_comptable.sql
 *             (comptes superadmin@omc.be / SuperAdmin123! et comptable@omc.be / Comptable123!)
 */
process.env.NODE_ENV = 'test';
const fs = require('fs');
const path = require('path');
const jwt = require('jsonwebtoken');
const request = require('supertest');
const app = require('../src/server');
const { sequelize } = require('../src/config/database');

const SECRET = process.env.JWT_SECRET || 'votre_secret_jwt_super_securise';
const S = Date.now(); // suffixe unique : le test peut être relancé sans nettoyer la base
const bearer = (t) => ({ Authorization: `Bearer ${t}` });

const connexion = async (email, mot_de_passe) => {
  const r = await request(app).post('/api/auth/login').send({ email, mot_de_passe });
  if (r.status !== 200) throw new Error(`Connexion impossible pour ${email} (${r.status}) : ${r.body.message}`);
  return r.body;
};
const inscrireClient = async (prenom) => {
  const email = `${prenom.toLowerCase()}.${S}@test.be`;
  const r = await request(app).post('/api/auth/register')
    .send({ nom: 'Test', prenom, email, mot_de_passe: 'Client1234!', adresse: 'Rue du Test 1', ville: 'Bruxelles', code_postal: '1000' });
  if (r.status !== 201) throw new Error(`Inscription impossible (${r.status}) : ${r.body.message}`);
  return r.body;
};

let SA, ADM, CPT, CL1, CL2, devisCL1, devisCL2, factureId, compteCree;

beforeAll(async () => {
  SA = (await connexion('superadmin@omc.be', 'SuperAdmin123!')).token;
  CPT = (await connexion('comptable@omc.be', 'Comptable123!')).token;
  // un admin de test créé par le super-admin
  const emailAdm = `admin.${S}@omc.be`;
  await request(app).post('/api/permissions/comptes').set(bearer(SA))
    .send({ prenom: 'Alex', nom: 'Admin', email: emailAdm, mot_de_passe: 'Admin1234!', role: 'admin' });
  ADM = (await connexion(emailAdm, 'Admin1234!')).token;
  // deux clients, chacun avec une demande de devis
  CL1 = (await inscrireClient('Camille')).token;
  CL2 = (await inscrireClient('Dylan')).token;
  devisCL1 = (await request(app).post('/api/devis').set(bearer(CL1)).send({ notes: 'Demande Camille', lignes: [{ description_personnalisee: 'Panneau', quantite: 1, prix_unitaire: 1000 }] })).body.data.id_devis;
  devisCL2 = (await request(app).post('/api/devis').set(bearer(CL2)).send({ notes: 'Demande Dylan', lignes: [{ description_personnalisee: 'Onduleur', quantite: 1, prix_unitaire: 500 }] })).body.data.id_devis;
  // une facture (conversion par l'admin) pour les tests PEPPOL
  // Depuis l'étape 4, seul un devis avec au moins une ligne et accepté devient une facture
  // Demande du prof : l'admin envoie le devis, le client l'accepte
  await request(app).patch(`/api/devis/${devisCL1}/statut`).set(bearer(ADM)).send({ statut: 'envoye' });
  await request(app).patch(`/api/devis/${devisCL1}/reponse`).set(bearer(CL1)).send({ decision: 'accepte' });
  factureId = (await request(app).post(`/api/devis/${devisCL1}/convertir-facture`).set(bearer(ADM))).body.data.id_facture;
});

afterAll(async () => {
  fs.writeFileSync(path.join(__dirname, 'resultats-b1.json'), JSON.stringify({
    date: new Date().toISOString(), resultats: RESULTATS
  }, null, 2));
  await sequelize.close();
});

// Petit enregistreur : chaque test note son identifiant, l'attendu et l'obtenu.
const RESULTATS = [];
const cas = (id, titre, attendu, fn) => test(`${id} — ${titre}`, async () => {
  let obtenu = '?';
  try {
    obtenu = await fn();
    expect(obtenu).toBe(attendu);
    RESULTATS.push({ id, titre, attendu, obtenu, resultat: 'Réussi' });
  } catch (e) {
    RESULTATS.push({ id, titre, attendu, obtenu, resultat: 'Échoué' });
    throw e;
  }
});

// ---------------------------------------------------------------- B.1.1
describe('B.1.1 — Créer et gérer les comptes et les rôles', () => {
  cas('B.1.1-1', 'Le super-admin crée un compte Comptable', 201, async () => {
    const r = await request(app).post('/api/permissions/comptes').set(bearer(SA))
      .send({ prenom: 'Nora', nom: 'Compta', email: `nora.${S}@omc.be`, mot_de_passe: 'Compta1234!', role: 'comptable' });
    compteCree = r.body.data;
    return r.status;
  });
  cas('B.1.1-2', 'Le nouveau comptable se connecte et reçoit le rôle Comptable', 'comptable', async () =>
    (await connexion(`nora.${S}@omc.be`, 'Compta1234!')).data.role);
  cas('B.1.1-3', 'Le super-admin change le rôle (Comptable → Admin)', 200, async () =>
    (await request(app).patch(`/api/permissions/comptes/${compteCree.id_utilisateur}/role`).set(bearer(SA)).send({ role: 'admin' })).status);
  cas('B.1.1-4', 'Le changement de rôle est écrit dans le journal d\'audit', 'comptable → admin', async () => {
    const r = await request(app).get('/api/permissions/audit').set(bearer(SA));
    const l = r.body.data.find((a) => a.action === 'changement_role' && a.id_entite === compteCree.id_utilisateur);
    return l ? `${l.ancienne_valeur} → ${l.nouvelle_valeur}` : 'absent';
  });
  cas('B.1.1-5', 'L\'admin ne peut pas créer de compte', 403, async () =>
    (await request(app).post('/api/permissions/comptes').set(bearer(ADM))
      .send({ prenom: 'X', nom: 'Y', email: `x.${S}@omc.be`, mot_de_passe: 'Xxxx1234!', role: 'comptable' })).status);
  cas('B.1.1-6', 'L\'inscription publique crée toujours un client (même si on envoie role=admin)', 'client', async () => {
    const r = await request(app).post('/api/auth/register')
      .send({ nom: 'Pirate', prenom: 'Paul', email: `paul.${S}@test.be`, mot_de_passe: 'Paul1234!', role: 'admin' });
    return r.body.data.role;
  });
  cas('B.1.1-7', 'Un rôle inconnu est refusé', 400, async () =>
    (await request(app).post('/api/permissions/comptes').set(bearer(SA))
      .send({ prenom: 'Z', nom: 'Z', email: `z.${S}@omc.be`, mot_de_passe: 'Zzzz1234!', role: 'directeur' })).status);
});

// ---------------------------------------------------------------- B.1.2
describe('B.1.2 — Chaque rôle a les bons accès', () => {
  cas('B.1.2-1', 'Le comptable lit les devis', 200, async () =>
    (await request(app).get('/api/devis').set(bearer(CPT))).status);
  cas('B.1.2-2', 'Le comptable lit les factures', 200, async () =>
    (await request(app).get('/api/factures').set(bearer(CPT))).status);
  cas('B.1.2-3', 'Le client crée une demande de devis', 201, async () =>
    (await request(app).post('/api/devis').set(bearer(CL1)).send({ lignes: [{ description_personnalisee: 'Panneau', quantite: 1, prix_unitaire: 100 }] })).status);
  cas('B.1.2-4', 'Le client ne reçoit que ses propres devis', true, async () => {
    const r = await request(app).get('/api/devis').set(bearer(CL1));
    const ids = r.body.data.map((d) => d.id_devis);
    return ids.length >= 1 && ids.includes(devisCL1) && !ids.includes(devisCL2);
  });
  cas('B.1.2-5', 'L\'admin lit la liste des comptes', 200, async () =>
    (await request(app).get('/api/permissions/comptes').set(bearer(ADM))).status);
  cas('B.1.2-6', 'Le comptable voit les clients sans téléphone, e-mail ni notes', true, async () => {
    const r = await request(app).get('/api/clients').set(bearer(CPT));
    const c = r.body.data[0] || {};
    return r.status === 200 && 'nom' in c && 'numero_tva' in c && !('telephone' in c) && !('email' in c) && !('notes' in c);
  });
  cas('B.1.2-7', 'L\'écran reçoit les bons droits du comptable', 'devis:L etats:L ecritures:CLV', async () => {
    const d = (await request(app).get('/api/permissions/moi').set(bearer(CPT))).body.data.droits;
    return `devis:${d.devis} etats:${d.etats} ecritures:${d.ecritures}`;
  });
});

// ---------------------------------------------------------------- TC-07
describe('TC-07 — Actions interdites : refus 403 avant toute action', () => {
  cas('TC-07-devis-a', 'Admin accepte un devis à la place du client', 403, async () =>
    (await request(app).patch(`/api/devis/${devisCL2}/statut`).set(bearer(ADM)).send({ statut: 'accepte' })).status);
  cas('TC-07-devis-b', 'Client accepte le devis d\'un autre client', 403, async () => {
    await request(app).patch(`/api/devis/${devisCL2}/statut`).set(bearer(ADM)).send({ statut: 'envoye' });
    return (await request(app).patch(`/api/devis/${devisCL2}/reponse`).set(bearer(CL1)).send({ decision: 'accepte' })).status;
  });
  cas('TC-07a', 'Comptable crée un devis', 403, async () =>
    (await request(app).post('/api/devis').set(bearer(CPT)).send({ montant_ht: 1 })).status);
  cas('TC-07b', 'Comptable modifie un devis', 403, async () =>
    (await request(app).put(`/api/devis/${devisCL1}`).set(bearer(CPT)).send({ notes: 'x' })).status);
  cas('TC-07c', 'Comptable crée un compte utilisateur', 403, async () =>
    (await request(app).post('/api/permissions/comptes').set(bearer(CPT))
      .send({ prenom: 'A', nom: 'B', email: `ab.${S}@omc.be`, mot_de_passe: 'Abcd1234!', role: 'admin' })).status);
  cas('TC-07d', 'Comptable lit le journal d\'audit', 403, async () =>
    (await request(app).get('/api/permissions/audit').set(bearer(CPT))).status);
  cas('TC-07e', 'Comptable envoie une facture par PEPPOL', 403, async () =>
    (await request(app).post(`/api/peppol/facture/${factureId}/send`).set(bearer(CPT))).status);
  cas('TC-07f', 'Client lit la liste des comptes', 403, async () =>
    (await request(app).get('/api/permissions/comptes').set(bearer(CL1))).status);
  cas('TC-07g', 'Client envoie une facture par PEPPOL', 403, async () =>
    (await request(app).post(`/api/peppol/facture/${factureId}/send`).set(bearer(CL1))).status);
  cas('TC-07h', 'Client télécharge le XML PEPPOL', 403, async () =>
    (await request(app).get(`/api/peppol/facture/${factureId}/xml`).set(bearer(CL1))).status);
  cas('TC-07i', 'Client ouvre le devis d\'un autre client', 403, async () =>
    (await request(app).get(`/api/devis/${devisCL2}`).set(bearer(CL1))).status);
  cas('TC-07j', 'Admin lit le journal d\'audit', 403, async () =>
    (await request(app).get('/api/permissions/audit').set(bearer(ADM))).status);
});

// ---------------------------------------------------------------- TC-14
describe('TC-14 — Jeton expiré, absent ou falsifié : 401', () => {
  cas('TC-14a', 'Jeton expiré → 401 « Session expirée »', '401 JETON_EXPIRE', async () => {
    const expire = jwt.sign({ id: 1, exp: Math.floor(Date.now() / 1000) - 60 }, SECRET);
    const r = await request(app).get('/api/devis').set(bearer(expire));
    return `${r.status} ${r.body.code}`;
  });
  cas('TC-14b', 'Aucun jeton → 401', 401, async () =>
    (await request(app).get('/api/devis')).status);
  cas('TC-14c', 'Jeton falsifié (mauvaise signature) → 401', 401, async () =>
    (await request(app).get('/api/devis').set(bearer(jwt.sign({ id: 1 }, 'faux_secret')))).status);
});
