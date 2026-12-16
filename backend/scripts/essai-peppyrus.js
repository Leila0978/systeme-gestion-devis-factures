/**
 * ESSAI RÉEL SUR PEPPYRUS (environnement de test du réseau PEPPOL)
 * -----------------------------------------------------------------
 * Envoie le XML UBL d'une facture de la base à l'API de test Peppyrus et affiche
 * exactement ce que Peppyrus répond : accepté (Sent), refusé (Failed / 422) et pourquoi.
 * Contrairement à l'écran Factures, l'essai n'est pas bloqué par nos propres contrôles
 * (annuaire C3…) : on veut voir la réponse du réseau lui-même.
 *
 * Utilisation (dans backend) :
 *   read -s PEPPOL_API_KEY && export PEPPOL_API_KEY      ← coller la clé, rien ne s'affiche
 *   node scripts/essai-peppyrus.js                        ← dernière facture émise d'un client professionnel
 *   node scripts/essai-peppyrus.js F-2026-008             ← une facture précise
 *   node scripts/essai-peppyrus.js F-2026-008 0208:0123456749   ← en forçant le destinataire
 */
require('dotenv').config();
const pool = require('../src/peppol/db');
const { lireFacture, lireVendeur } = require('../src/peppol/lecture');
const { genererUbl } = require('../src/peppol/ubl');
const { creerConnecteur, expediteurDuXml } = require('../src/peppol/connecteur');

const pause = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const [numero, destinataireForce] = process.argv.slice(2);
  if (!process.env.PEPPOL_API_KEY) throw new Error('Clé absente : faites d\'abord  read -s PEPPOL_API_KEY && export PEPPOL_API_KEY');

  const { rows } = await pool.query(
    `SELECT f.id_facture, f.numero_facture FROM facture f JOIN client c ON c.id_client = f.id_client
     WHERE f.statut_document = 'emise' AND ($1::text IS NULL OR f.numero_facture = $1)
       AND ($1::text IS NOT NULL OR c.type_client = 'professionnel')
     ORDER BY f.id_facture DESC LIMIT 1`, [numero || null]);
  if (!rows.length) throw new Error(numero ? `Facture ${numero} introuvable ou pas émise` : 'Aucune facture émise pour un client professionnel');

  const doc = await lireFacture(pool, rows[0].id_facture);
  const vendeur = await lireVendeur(pool);
  const xml = genererUbl(doc, vendeur);
  const expediteur = expediteurDuXml(xml);
  const destinataire = destinataireForce || `0208:${doc.client.numeroEntreprise}`;
  const peppyrus = creerConnecteur({ fournisseur: 'peppyrus' });

  console.log(`\nFacture      : ${rows[0].numero_facture} (${doc.client.nom})`);
  console.log(`Expéditeur   : ${expediteur}  → dans l'annuaire de test : ${await peppyrus.estDansAnnuaire(expediteur) ? 'oui' : 'non'}`);
  console.log(`Destinataire : ${destinataire}  → dans l'annuaire de test : ${await peppyrus.estDansAnnuaire(destinataire) ? 'oui' : 'non'}`);
  console.log('\nEnvoi à Peppyrus…');

  let r = await peppyrus.envoyer({ xml, destinataire });
  console.log(`Réponse      : ${r.resultat.toUpperCase()}${r.reference ? `  (message ${r.reference})` : ''}`);
  if (r.motif) console.log(`Motif        : ${r.motif}`);

  // Un message accepté par l'API part ensuite sur le réseau : on suit son dossier (Outbox → Sent / Failed)
  for (let i = 0; r.reference && r.resultat === 'recu' && i < 8; i += 1) {
    await pause(5000);
    r = (await peppyrus.consulter(r.reference)) || r;
    console.log(`  … après ${(i + 1) * 5} s : ${r.resultat.toUpperCase()}${r.motif ? ` — ${r.motif}` : ''}`);
  }
  console.log('\nLe message est aussi visible sur customer.test.peppyrus.be → Messages.\n');
}

main()
  .catch((e) => { console.error(`\n❌ ${e.message}\n`); process.exitCode = 1; })
  .finally(() => pool.end());
