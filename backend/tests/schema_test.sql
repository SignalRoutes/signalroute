-- Extrait de l'annexe 12.3, pour tester l'authentification seulement.
-- Le schéma officiel reste sous la responsabilité du rôle 8.
CREATE TABLE IF NOT EXISTS equipe (
  id_equipe SERIAL PRIMARY KEY,
  nom VARCHAR(100) NOT NULL,
  id_responsable INTEGER
);
CREATE TABLE IF NOT EXISTS utilisateur (
  id_utilisateur SERIAL PRIMARY KEY,
  nom VARCHAR(100) NOT NULL,
  email VARCHAR(150) NOT NULL UNIQUE,
  telephone VARCHAR(20),
  mot_de_passe_hash VARCHAR(100) NOT NULL,
  role VARCHAR(15) NOT NULL CHECK (role IN ('citoyen','agent','administrateur')),
  statut_compte VARCHAR(10) NOT NULL DEFAULT 'actif' CHECK (statut_compte IN ('actif','suspendu')),
  date_creation TIMESTAMP NOT NULL DEFAULT now(),
  id_equipe INTEGER REFERENCES equipe(id_equipe)
);
