-- Colonnes ajoutées, reprise des données existantes, puis contraintes.
BEGIN;
ALTER TABLE client ADD COLUMN IF NOT EXISTS numero_entreprise CHAR(10);
ALTER TABLE devis ADD COLUMN IF NOT EXISTS date_acceptation TIMESTAMP;          -- A.2.2
ALTER TABLE ligne_devis
  ADD COLUMN IF NOT EXISTS intitule VARCHAR(255), ADD COLUMN IF NOT EXISTS unite VARCHAR(30),
  ADD COLUMN IF NOT EXISTS classification VARCHAR(100), ADD COLUMN IF NOT EXISTS id_taux INTEGER;
ALTER TABLE ligne_facture
  ADD COLUMN IF NOT EXISTS intitule VARCHAR(255), ADD COLUMN IF NOT EXISTS unite VARCHAR(30),
  ADD COLUMN IF NOT EXISTS classification VARCHAR(100), ADD COLUMN IF NOT EXISTS id_taux INTEGER;
ALTER TABLE ligne_devis   ALTER COLUMN id_prestation DROP NOT NULL;
ALTER TABLE ligne_facture ALTER COLUMN id_prestation DROP NOT NULL;
ALTER TABLE facture
  ADD COLUMN IF NOT EXISTS type_document VARCHAR(15), ADD COLUMN IF NOT EXISTS type_facture VARCHAR(15),
  ADD COLUMN IF NOT EXISTS pourcentage DECIMAL(5,2), ADD COLUMN IF NOT EXISTS statut_document VARCHAR(10),
  ADD COLUMN IF NOT EXISTS motif TEXT, ADD COLUMN IF NOT EXISTS id_facture_corrigee INTEGER,
  ADD COLUMN IF NOT EXISTS id_societe INTEGER,
  ADD COLUMN IF NOT EXISTS id_facture_remplacee INTEGER,                        -- A.2.2
  ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1;                  -- A.1.4

-- Reprise des lignes (règles R-02 et R-03)
UPDATE ligne_devis l SET unite = p.unite, classification = p.categorie,
  intitule = LEFT(COALESCE(NULLIF(l.description_personnalisee,''), p.nom),255)
FROM prestation_service p WHERE p.id_prestation = l.id_prestation;
UPDATE ligne_facture l SET unite = p.unite, classification = p.categorie,
  intitule = LEFT(COALESCE(NULLIF(l.description_personnalisee,''), p.nom),255)
FROM prestation_service p WHERE p.id_prestation = l.id_prestation;
UPDATE ligne_devis l SET id_taux = t.id_taux FROM taux_tva t, devis d
WHERE d.id_devis = l.id_devis AND t.regime = 'normal' AND t.taux = COALESCE(l.tva, d.taux_tva, 21);
UPDATE ligne_facture l SET id_taux = t.id_taux FROM taux_tva t
WHERE t.regime = 'normal' AND t.taux = COALESCE(l.tva, 21);

-- Reprise des factures (règle R-04)
UPDATE facture SET type_document = 'facture', statut_document = 'emise',
       id_societe = (SELECT MIN(id_societe) FROM societe), type_facture = 'solde';
UPDATE facture f SET type_facture = 'avancement'
WHERE f.id_devis IS NOT NULL AND EXISTS (
  SELECT 1 FROM facture g WHERE g.id_devis = f.id_devis
    AND (g.date_emission, g.id_facture) > (f.date_emission, f.id_facture));

-- Lignes de facture manquantes (règle R-05) : copie du devis si le HT concorde
INSERT INTO ligne_facture (ordre, quantite, prix_unitaire, tva, description_personnalisee,
       id_facture, id_prestation, intitule, unite, classification, id_taux)
SELECT l.ordre, l.quantite, l.prix_unitaire, l.tva, l.description_personnalisee,
       f.id_facture, l.id_prestation, l.intitule, l.unite, l.classification, l.id_taux
FROM facture f INNER JOIN ligne_devis l ON l.id_devis = f.id_devis
WHERE NOT EXISTS (SELECT 1 FROM ligne_facture x WHERE x.id_facture = f.id_facture)
  AND f.montant_ht = (SELECT SUM(total_ligne) FROM ligne_devis y WHERE y.id_devis = f.id_devis);
-- sinon une ligne « Reprise », seulement si TVA / HT correspond à un taux légal
INSERT INTO ligne_facture (ordre, quantite, prix_unitaire, tva, id_facture, intitule, id_taux)
SELECT 1, 1, f.montant_ht, t.taux, f.id_facture, 'Reprise ' || f.numero_facture, t.id_taux
FROM facture f INNER JOIN taux_tva t
  ON t.regime = 'normal' AND ROUND(f.montant_ht * t.taux / 100, 2) = f.montant_tva
WHERE f.montant_ht > 0
  AND NOT EXISTS (SELECT 1 FROM ligne_facture x WHERE x.id_facture = f.id_facture);

-- Contraintes (posées après le remplissage)
ALTER TABLE ligne_devis ALTER COLUMN intitule SET NOT NULL, ALTER COLUMN id_taux SET NOT NULL,
  ADD CONSTRAINT fk_ligne_devis_taux FOREIGN KEY (id_taux) REFERENCES taux_tva(id_taux),
  ADD CONSTRAINT ck_ligne_devis_prix CHECK (prix_unitaire >= 0);
ALTER TABLE ligne_facture ALTER COLUMN intitule SET NOT NULL, ALTER COLUMN id_taux SET NOT NULL,
  ADD CONSTRAINT fk_ligne_facture_taux FOREIGN KEY (id_taux) REFERENCES taux_tva(id_taux),
  ADD CONSTRAINT ck_ligne_facture_prix CHECK (prix_unitaire >= 0);
ALTER TABLE facture
  ALTER COLUMN type_document SET DEFAULT 'facture', ALTER COLUMN type_document SET NOT NULL,
  ALTER COLUMN statut_document SET DEFAULT 'brouillon', ALTER COLUMN statut_document SET NOT NULL,
  ALTER COLUMN id_societe SET NOT NULL,
  ADD CONSTRAINT ck_facture_type_document CHECK (type_document IN ('facture','note_credit')),
  ADD CONSTRAINT ck_facture_statut_document CHECK (statut_document IN ('brouillon','emise')),
  ADD CONSTRAINT ck_facture_type_facture CHECK (type_facture IN ('acompte','avancement','solde')),
  ADD CONSTRAINT ck_facture_ou_note_credit CHECK (
     (type_document = 'facture' AND type_facture IS NOT NULL AND id_facture_corrigee IS NULL)
  OR (type_document = 'note_credit' AND type_facture IS NULL AND id_facture_corrigee IS NOT NULL
      AND motif IS NOT NULL AND id_facture_remplacee IS NULL)),
  ADD CONSTRAINT ck_facture_etape_devis CHECK (type_facture NOT IN ('acompte','avancement') OR id_devis IS NOT NULL),
  ADD CONSTRAINT ck_facture_pas_elle_meme CHECK (id_facture <> id_facture_corrigee
      AND id_facture <> id_facture_remplacee),
  ADD CONSTRAINT uq_facture_remplacee UNIQUE (id_facture_remplacee),
  ADD CONSTRAINT fk_facture_corrigee FOREIGN KEY (id_facture_corrigee) REFERENCES facture(id_facture),
  ADD CONSTRAINT fk_facture_remplacee FOREIGN KEY (id_facture_remplacee) REFERENCES facture(id_facture),
  ADD CONSTRAINT fk_facture_societe FOREIGN KEY (id_societe) REFERENCES societe(id_societe);

-- Clé BCE modulo 97 (NOT VALID : les anciennes fiches ne sont pas bloquées)
ALTER TABLE client ADD CONSTRAINT ck_client_bce CHECK (
  CASE WHEN numero_entreprise IS NULL THEN TRUE
       WHEN numero_entreprise ~ '^[01][0-9]{9}$' THEN
            97 - MOD(CAST(SUBSTRING(numero_entreprise,1,8) AS INTEGER), 97)
            = CAST(SUBSTRING(numero_entreprise,9,2) AS INTEGER)
       ELSE FALSE END) NOT VALID;

-- E-06 : on ne supprime plus en cascade ce qui touche aux devis et aux factures
DO $$
DECLARE r RECORD;
BEGIN
  FOR r IN SELECT c.conname, c.conrelid::regclass AS t
           FROM pg_constraint c
           INNER JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
           WHERE c.contype = 'f'
             AND ((c.conrelid = 'devis'::regclass AND a.attname IN ('id_client','id_utilisateur'))
               OR (c.conrelid = 'facture'::regclass AND a.attname IN ('id_client','id_devis','id_utilisateur')))
  LOOP
    EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', r.t, r.conname);
  END LOOP;
END $$;
ALTER TABLE devis
  ADD CONSTRAINT fk_devis_client FOREIGN KEY (id_client) REFERENCES client(id_client) ON DELETE RESTRICT,
  ADD CONSTRAINT fk_devis_utilisateur FOREIGN KEY (id_utilisateur) REFERENCES utilisateur(id_utilisateur) ON DELETE RESTRICT;
ALTER TABLE facture
  ADD CONSTRAINT fk_facture_client FOREIGN KEY (id_client) REFERENCES client(id_client) ON DELETE RESTRICT,
  ADD CONSTRAINT fk_facture_devis FOREIGN KEY (id_devis) REFERENCES devis(id_devis) ON DELETE RESTRICT,
  ADD CONSTRAINT fk_facture_utilisateur FOREIGN KEY (id_utilisateur) REFERENCES utilisateur(id_utilisateur) ON DELETE RESTRICT;

-- A.4.1 : un document ne se référence pas lui-même
ALTER TABLE facture ADD CONSTRAINT ck_facture_pas_auto_reference
  CHECK ((id_facture_remplacee IS NULL OR id_facture_remplacee <> id_facture)
     AND (id_facture_corrigee  IS NULL OR id_facture_corrigee  <> id_facture));
COMMIT;
