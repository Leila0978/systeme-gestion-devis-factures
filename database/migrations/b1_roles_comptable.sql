-- =====================================================================
-- Étape 3 — Partie 1 (B.1) : rôle Comptable et matrice des permissions
-- Migration ADDITIVE : n'efface aucune donnée, ne supprime aucune table.
-- Peut être relancée sans erreur (IF NOT EXISTS / ON CONFLICT).
-- Lancer :  psql -d omc_db -f database/migrations/b1_roles_comptable.sql
-- =====================================================================
BEGIN;

-- 1. Quatre rôles autorisés (on remplace seulement la règle de contrôle,
--    les comptes existants « admin » et « client » restent valides).
ALTER TABLE utilisateur DROP CONSTRAINT IF EXISTS utilisateur_role_check;
ALTER TABLE utilisateur ADD CONSTRAINT utilisateur_role_check
  CHECK (role IN ('super_admin', 'admin', 'comptable', 'client'));

-- 2. Journal d'audit : qui, quand, quoi, ancienne et nouvelle valeur (EF-TRA-001)
CREATE TABLE IF NOT EXISTS journal_audit (
  id_audit        SERIAL PRIMARY KEY,
  date_action     TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  id_utilisateur  INTEGER REFERENCES utilisateur(id_utilisateur),
  action          VARCHAR(50)  NOT NULL,
  entite          VARCHAR(50)  NOT NULL,
  id_entite       INTEGER,
  ancienne_valeur TEXT,
  nouvelle_valeur TEXT
);
CREATE INDEX IF NOT EXISTS idx_journal_audit_date ON journal_audit(date_action DESC);

-- 3. Comptes de test (mots de passe chiffrés bcrypt) :
--    superadmin@omc.be / SuperAdmin123!     comptable@omc.be / Comptable123!
INSERT INTO utilisateur (nom, prenom, email, mot_de_passe, role, actif) VALUES
  ('Admin', 'Super', 'superadmin@omc.be', '$2a$10$97xVv9UekzpSR2QwsHGYUeOxBO9REVvjH2aShBD0srdkkgvSoPjpO', 'super_admin', TRUE),
  ('Comptable', 'Claire', 'comptable@omc.be', '$2a$10$0rV5A8lh/13YCyOeqAjWcOLXQz17k8X4k9QtKDAk/pQBwpOEJ6Ugi', 'comptable', TRUE)
ON CONFLICT (email) DO NOTHING;

COMMIT;
