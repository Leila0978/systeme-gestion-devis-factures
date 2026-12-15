-- =====================================================================
-- Exercice avec une date de début libre (point 7 du prof)
-- ---------------------------------------------------------------------
-- Jusqu'ici, les exercices étaient créés à la main (1er janvier → 31 décembre).
-- creer_exercice(début, fin) permet un exercice qui commence n'importe quel jour
-- (ex. 27/02/2028 → 26/02/2029) et crée ses trimestres automatiquement.
-- Règles :
--   EXE-1 la date de fin suit la date de début ;
--   EXE-2 un exercice dure au plus 24 mois (cas du premier exercice d'une société) ;
--   EXE-3 il ne chevauche aucun exercice existant ;
--   EXE-4 s'il y a déjà des exercices avant lui, il commence le lendemain de la fin du précédent
--         (pas de trou dans la comptabilité).
-- Trimestres : par pas de 3 mois depuis la date de début ; le dernier s'arrête à la date de fin.
-- Modification possible jusqu'au 20 du mois qui suit la fin du trimestre (même règle qu'avant).
-- À lancer après b2_05_regles_metier.sql. Peut être relancé.
-- =====================================================================
BEGIN;

CREATE OR REPLACE FUNCTION creer_exercice(p_debut DATE, p_fin DATE)
RETURNS INTEGER LANGUAGE plpgsql AS $$
DECLARE v_id INTEGER; v_prec DATE; o exercice%ROWTYPE;
BEGIN
  IF p_debut IS NULL OR p_fin IS NULL OR p_fin <= p_debut THEN
    RAISE EXCEPTION 'EXE-1 : la date de fin de l''exercice doit suivre sa date de début';
  END IF;
  IF p_fin > CAST(p_debut + INTERVAL '24 months' - INTERVAL '1 day' AS DATE) THEN
    RAISE EXCEPTION 'EXE-2 : un exercice dure au plus 24 mois';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('creer_exercice'));   -- deux créations simultanées : l'une après l'autre
  SELECT * INTO o FROM exercice WHERE date_debut <= p_fin AND date_fin >= p_debut LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'EXE-3 : cet exercice chevauche l''exercice du % au %',
      to_char(o.date_debut, 'DD/MM/YYYY'), to_char(o.date_fin, 'DD/MM/YYYY');
  END IF;
  SELECT MAX(date_fin) INTO v_prec FROM exercice WHERE date_fin < p_debut;
  IF v_prec IS NOT NULL AND p_debut <> v_prec + 1 THEN
    RAISE EXCEPTION 'EXE-4 : l''exercice doit commencer le %, lendemain de la fin de l''exercice précédent',
      to_char(v_prec + 1, 'DD/MM/YYYY');
  END IF;

  INSERT INTO exercice (date_debut, date_fin) VALUES (p_debut, p_fin) RETURNING id_exercice INTO v_id;
  INSERT INTO periode (type, date_debut, date_fin, date_limite_modification, id_exercice)
  SELECT 'trimestre', CAST(d AS DATE), x.fin,
         CAST(date_trunc('month', x.fin) + INTERVAL '1 month' + INTERVAL '19 days' AS DATE), v_id
  FROM generate_series(p_debut, p_fin, INTERVAL '3 months') AS d,
       LATERAL (SELECT LEAST(CAST(d + INTERVAL '3 months' - INTERVAL '1 day' AS DATE), p_fin) AS fin) x;
  RETURN v_id;
END $$;

COMMIT;
