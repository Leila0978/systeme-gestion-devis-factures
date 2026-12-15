#!/bin/bash
set -e
cd "$(dirname "$0")"
BASE="${DB_NAME:-omc_integ}"
UTILISATEUR_PG="${PGUSER:-$(whoami)}"
export PGCLIENTENCODING=UTF8
export PGOPTIONS="-c client_min_messages=warning"
if command -v psql >/dev/null 2>&1; then PSQL="psql"
elif [ -x /opt/homebrew/opt/postgresql@16/bin/psql ]; then PSQL="/opt/homebrew/opt/postgresql@16/bin/psql"
elif [ -x /usr/local/opt/postgresql@16/bin/psql ]; then PSQL="/usr/local/opt/postgresql@16/bin/psql"
else echo "❌ psql introuvable : brew install postgresql@16"; exit 1; fi
echo "✅ psql : $PSQL (utilisateur PostgreSQL : $UTILISATEUR_PG)"
if ! "$PSQL" -U "$UTILISATEUR_PG" -d postgres -c "SELECT 1;" >/dev/null 2>&1; then
  echo "❌ PostgreSQL ne répond pas : brew services start postgresql@16"; exit 1; fi
echo "→ Création de la base $BASE (omc_db n'est pas touchée)"
"$PSQL" -U "$UTILISATEUR_PG" -d postgres -q -c "DROP DATABASE IF EXISTS $BASE WITH (FORCE);" -c "CREATE DATABASE $BASE;"
for s in schema.sql migrations/b1_roles_comptable.sql b2_02_tables_comptables.sql b2_03_reference.sql migrations/plan_comptable_pcmn.sql b2_04_evolution_existant.sql b2_05_regles_metier.sql b2_11_paiement.sql 10_tva_etat.sql consultations_comptables.sql migrations/journaux_notes_credit.sql migrations/solde_tva_ajustement.sql migrations/ecritures_acompte_achat.sql migrations/etape5_peppol.sql migrations/archivage_factures.sql migrations/exercice_date_libre.sql test/etape5_donnees_demo.sql test/scenario_prof.sql test/donnees_bilan_annuel.sql; do
  echo "→ database/$s"
  "$PSQL" -U "$UTILISATEUR_PG" -d "$BASE" -q -v ON_ERROR_STOP=1 -f "database/$s" >/dev/null
done
echo "→ deploiement/vendeur-peppyrus.sql"
"$PSQL" -U "$UTILISATEUR_PG" -d "$BASE" -q -v ON_ERROR_STOP=1 -f deploiement/vendeur-peppyrus.sql >/dev/null
echo "✅ Base $BASE prête"
if [ ! -f backend/.env ]; then
  cp backend/.env.example backend/.env
  SECRET=$(openssl rand -hex 24)
  sed -i '' -e "s/^DB_NAME=.*/DB_NAME=$BASE/" -e "s/^DB_USER=.*/DB_USER=$UTILISATEUR_PG/" -e "s/^DB_PASSWORD=.*/DB_PASSWORD=/" -e "s/^JWT_SECRET=.*/JWT_SECRET=$SECRET/" backend/.env
  echo "✅ backend/.env créé"
else
  echo "ℹ️  backend/.env existe déjà : vérifier DB_NAME=$BASE et DB_USER=$UTILISATEUR_PG"
fi
echo "→ npm install (backend)"; (cd backend && npm install --silent)
echo "→ npm install (frontend)"; (cd frontend && npm install --silent)
echo ""
echo "✅ Installation terminée."
