/**
 * Journal d'audit (EF-TRA-001) : qui, quand, quoi, ancienne et nouvelle valeur.
 * Table journal_audit créée par database/migrations/b1_roles_comptable.sql.
 */
const { sequelize } = require('../config/database');

const enregistrerAudit = async ({ idUtilisateur, action, entite, idEntite = null, ancienne = null, nouvelle = null }, transaction) => {
  await sequelize.query(
    `INSERT INTO journal_audit (id_utilisateur, action, entite, id_entite, ancienne_valeur, nouvelle_valeur)
     VALUES (:idUtilisateur, :action, :entite, :idEntite, :ancienne, :nouvelle)`,
    {
      replacements: {
        idUtilisateur, action, entite, idEntite,
        ancienne: ancienne === null ? null : String(ancienne),
        nouvelle: nouvelle === null ? null : String(nouvelle)
      },
      transaction
    }
  );
};

const lireAudit = async () => {
  const [lignes] = await sequelize.query(
    `SELECT a.id_audit, a.date_action, a.action, a.entite, a.id_entite,
            a.ancienne_valeur, a.nouvelle_valeur,
            u.prenom || ' ' || u.nom AS auteur, u.email AS email_auteur,
            c.prenom || ' ' || c.nom AS compte_concerne
       FROM journal_audit a
       LEFT JOIN utilisateur u ON u.id_utilisateur = a.id_utilisateur
       LEFT JOIN utilisateur c ON a.entite = 'utilisateur' AND c.id_utilisateur = a.id_entite
      ORDER BY a.date_action DESC, a.id_audit DESC
      LIMIT 500`
  );
  return lignes;
};

module.exports = { enregistrerAudit, lireAudit };
