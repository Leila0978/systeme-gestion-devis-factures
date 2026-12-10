'use strict';
/**
 * Contrôles d'identifiants belges : n° d'entreprise (BCE), TVA, IBAN,
 * et communication structurée (+++xxx/xxxx/xxxxx+++).
 */

/** N° d'entreprise : 10 chiffres, commence par 0 ou 1, clé = 97 − (8 premiers chiffres mod 97). */
function bceValide(numero) {
  const n = normaliserBce(numero);
  if (!/^[01]\d{9}$/.test(n)) return false;
  const base = Number(n.slice(0, 8));
  const cle = Number(n.slice(8));
  return 97 - (base % 97) === cle;
}

/** « BE 0876.543.270 » → « 0876543270 ». Retourne '' si vide. */
function normaliserBce(numero) {
  if (numero === null || numero === undefined) return '';
  return String(numero).replace(/^BE/i, '').replace(/[\s.\-]/g, '');
}

/** TVA belge = « BE » + n° d'entreprise valide. */
function tvaBelgeValide(tva) {
  const t = String(tva || '').replace(/[\s.\-]/g, '').toUpperCase();
  return /^BE[01]\d{9}$/.test(t) && bceValide(t.slice(2));
}

/** IBAN (ISO 13616) : contrôle mod 97 sur la forme réarrangée. */
function ibanValide(iban) {
  const s = String(iban || '').replace(/\s/g, '').toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(s)) return false;
  if (s.startsWith('BE') && s.length !== 16) return false;
  const r = s.slice(4) + s.slice(0, 4);
  let reste = 0;
  for (const ch of r) {
    const v = /[A-Z]/.test(ch) ? String(ch.charCodeAt(0) - 55) : ch;
    for (const d of v) reste = (reste * 10 + Number(d)) % 97;
  }
  return reste === 1;
}

/**
 * Communication structurée belge à partir du n° de facture (FACT-2026-0001 → 202600000143).
 * 10 chiffres + clé mod 97 (97 si le reste vaut 0). Renvoie les 12 chiffres (BT-83).
 */
function communicationStructuree(numeroFacture) {
  const chiffres = String(numeroFacture).replace(/\D/g, '').slice(-10).padStart(10, '0');
  let cle = Number(BigInt(chiffres) % 97n);
  if (cle === 0) cle = 97;
  return chiffres + String(cle).padStart(2, '0');
}

function formaterCommunication(c12) {
  return `+++${c12.slice(0, 3)}/${c12.slice(3, 7)}/${c12.slice(7)}+++`;
}

module.exports = {
  bceValide, normaliserBce, tvaBelgeValide, ibanValide,
  communicationStructuree, formaterCommunication,
};
