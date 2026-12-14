/**
 * Traduction des refus de la base en réponses HTTP claires.
 * ---------------------------------------------------------
 * Les triggers de la partie 2 (b2_05_regles_metier.sql) refusent une opération
 * avec RAISE EXCEPTION 'CODE : message'. Sans ce module, ces refus sortaient en 500.
 *
 * Règle commune des codes (livrable 3, correction des incohérences) :
 *   422 = règle métier refusée (devis non accepté, écriture déséquilibrée…)
 *   Tout refus d'une règle (doublon, déjà comptabilisée, action simultanée…) → 422 aussi.
 *   401 = pas connecté ; 403 = le rôle ne permet pas l'action (seuls autres refus gardés).
 */

class ErreurMetier extends Error {
  constructor(statut, message) {
    super(message);
    this.statut = statut;
  }
}

// Message lisible : on retire le préfixe technique « DEV : », « RF-4 : »…
const nettoyer = (message) => {
  const m = String(message || '').replace(/^[A-Z]+(-\d+)?\s*:\s*/, '');
  return m.charAt(0).toUpperCase() + m.slice(1);   // « Écriture déséquilibrée… »
};

const repondreErreur = (res, error, contexte) => {
  if (error instanceof ErreurMetier) {
    return res.status(error.statut).json({ success: false, message: error.message });
  }
  const pg = error.parent || error.original || error;
  if (pg && pg.code === '23505') {          // la base refuse un doublon
    return res.status(422).json({ success: false, message: nettoyer(pg.message) });
  }
  if (pg && pg.code === 'P0001') {          // RAISE EXCEPTION d'un trigger : règle métier
    return res.status(422).json({ success: false, message: nettoyer(pg.message) });
  }
  console.error(`Erreur ${contexte || ''}:`, error);
  return res.status(500).json({ success: false, message: 'Erreur interne : ' + error.message });
};

module.exports = { ErreurMetier, repondreErreur };
