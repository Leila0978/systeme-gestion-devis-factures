// Interrupteur du module comptable (MODULE_COMPTABLE=0 pour le couper)
const actif = () => process.env.MODULE_COMPTABLE !== '0';

// Ressources de la matrice qui appartiennent à la comptabilité
const RESSOURCES_COMPTABLES = ['ecritures', 'achats', 'etats', 'comptabilite', 'cloture'];

// Crée l'écriture d'une facture émise. Retourne son numéro, ou null si le module est coupé.
const comptabiliserFacture = async (q, idFacture, idUtilisateur) => {
  if (!actif()) return null;
  const [cpt] = await q('SELECT comptabiliser_facture(:id, :user) AS id_ecriture',
    { id: idFacture, user: idUtilisateur });
  const [ecr] = await q('SELECT numero FROM ecriture WHERE id_ecriture = :id', { id: cpt.id_ecriture });
  return ecr.numero;
};

module.exports = { actif, RESSOURCES_COMPTABLES, comptabiliserFacture };
