#!/bin/sh
# Deux sessions sur la même facture. Travaille sur une COPIE de omc_test_sc7.
dropdb --if-exists omc_test_conc && createdb -T omc_test_sc7 omc_test_conc || exit 1
psql -v ON_ERROR_STOP=1 -d omc_test_conc -c "SELECT outils_test.facture('FACT-TEST-9', DATE '2026-12-10',
 'facture','solde', (SELECT id_client FROM client LIMIT 1), NULL, ARRAY[100.00], ARRAY[21.0]);" || exit 1
Q="SELECT comptabiliser_facture((SELECT id_facture FROM facture WHERE numero_facture='FACT-TEST-9'), outils_test.compta());"
( echo "BEGIN; $Q SELECT pg_sleep(5); COMMIT;" | psql -d omc_test_conc > session_A.txt 2>&1 ) &
sleep 1
echo "BEGIN; $Q COMMIT;" | psql -d omc_test_conc > session_B.txt 2>&1
wait
echo "--- Session A (attendu : un identifiant d'écriture, COMMIT)"; cat session_A.txt
echo "--- Session B (attendu : attend ~4 s puis ERREUR RM-3 ... déjà comptabilisée)"; cat session_B.txt
echo "--- Nombre d'écritures (attendu : 1)"
psql -d omc_test_conc -tc "SELECT COUNT(*) FROM ecriture e JOIN facture f USING (id_facture) WHERE f.numero_facture='FACT-TEST-9';"
