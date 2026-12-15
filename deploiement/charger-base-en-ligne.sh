#!/bin/bash
# Charge la base de l'application dans une base PostgreSQL en ligne (Neon).
# Usage :  bash deploiement/charger-base-en-ligne.sh "postgresql://utilisateur:motdepasse@hote/neondb?sslmode=require"
# ⚠️ Remet la base en ligne à zéro (tables de l'application supprimées puis recréées) → données de démo du prof.
set -e
cd "$(dirname "$0")/.."
URL="$1"
if [ -z "$URL" ]; then echo "❌ Donne l'adresse de la base entre guillemets (Neon → Connection string)"; exit 1; fi
export PGCLIENTENCODING=UTF8
export PGOPTIONS="-c client_min_messages=warning"
if command -v psql >/dev/null 2>&1; then PSQL="psql"
elif [ -x /opt/homebrew/opt/postgresql@16/bin/psql ]; then PSQL="/opt/homebrew/opt/postgresql@16/bin/psql"
elif [ -x /usr/local/opt/postgresql@16/bin/psql ]; then PSQL="/usr/local/opt/postgresql@16/bin/psql"
else echo "❌ psql introuvable : brew install postgresql@16"; exit 1; fi
"$PSQL" "$URL" -q -c "SELECT 1;" >/dev/null || { echo "❌ Connexion impossible : vérifie l'adresse"; exit 1; }
echo "→ Remise à zéro du schéma public"
"$PSQL" "$URL" -q -v ON_ERROR_STOP=1 -c "DROP SCHEMA public CASCADE; CREATE SCHEMA public;"
for s in schema.sql migrations/b1_roles_comptable.sql b2_02_tables_comptables.sql b2_03_reference.sql migrations/plan_comptable_pcmn.sql b2_04_evolution_existant.sql b2_05_regles_metier.sql b2_11_paiement.sql 10_tva_etat.sql consultations_comptables.sql migrations/journaux_notes_credit.sql migrations/solde_tva_ajustement.sql migrations/ecritures_acompte_achat.sql migrations/etape5_peppol.sql migrations/archivage_factures.sql migrations/exercice_date_libre.sql test/etape5_donnees_demo.sql test/scenario_prof.sql test/donnees_bilan_annuel.sql; do
  echo "→ database/$s"
  "$PSQL" "$URL" -q -v ON_ERROR_STOP=1 -f "database/$s" >/dev/null
done
echo "→ deploiement/vendeur-peppyrus.sql"
"$PSQL" "$URL" -q -v ON_ERROR_STOP=1 -f deploiement/vendeur-peppyrus.sql >/dev/null
echo "✅ Base en ligne prête"
