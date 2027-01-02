-- Copie du script de l'annexe 12.3 du cahier de projet, à exécuter sur une base vide.
-- Le schéma officiel reste sous la responsabilité du rôle 8.
CREATE EXTENSION IF NOT EXISTS postgis;

CREATE TABLE equipe (
  id_equipe SERIAL PRIMARY KEY,
  nom VARCHAR(100) NOT NULL,
  id_responsable INTEGER
);

CREATE TABLE utilisateur (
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

ALTER TABLE equipe ADD FOREIGN KEY (id_responsable) REFERENCES utilisateur(id_utilisateur);

CREATE TABLE categorie (
  id_categorie SERIAL PRIMARY KEY,
  nom VARCHAR(60) NOT NULL UNIQUE,
  description TEXT
);

CREATE TABLE zone (
  id_zone SERIAL PRIMARY KEY,
  nom VARCHAR(100) NOT NULL,
  limites GEOGRAPHY(POLYGON, 4326)
);

CREATE TABLE signalement (
  id_signalement SERIAL PRIMARY KEY,
  id_utilisateur INTEGER NOT NULL REFERENCES utilisateur(id_utilisateur),
  id_categorie INTEGER NOT NULL REFERENCES categorie(id_categorie),
  id_zone INTEGER REFERENCES zone(id_zone),
  id_signalement_principal INTEGER REFERENCES signalement(id_signalement),
  description VARCHAR(500),
  gravite VARCHAR(10) NOT NULL DEFAULT 'moyenne' CHECK (gravite IN ('faible','moyenne','urgente')),
  frequentation SMALLINT NOT NULL DEFAULT 1,
  position GEOGRAPHY(POINT, 4326) NOT NULL,
  adresse VARCHAR(200),
  statut VARCHAR(15) NOT NULL DEFAULT 'Nouveau'
    CHECK (statut IN ('Nouveau','Valide','Rejete','Pris en charge','En cours','Resolu','Annule')),
  nb_confirmations INTEGER NOT NULL DEFAULT 0,
  date_creation TIMESTAMP NOT NULL DEFAULT now(),
  date_archivage TIMESTAMP
);
CREATE INDEX idx_signalement_position ON signalement USING GIST (position);
CREATE INDEX idx_signalement_statut ON signalement (statut);
CREATE INDEX idx_signalement_categ ON signalement (id_categorie);
CREATE INDEX idx_signalement_zone ON signalement (id_zone);
CREATE INDEX idx_signalement_date ON signalement (date_creation);

CREATE TABLE photo (
  id_photo SERIAL PRIMARY KEY,
  id_signalement INTEGER NOT NULL REFERENCES signalement(id_signalement),
  chemin_fichier VARCHAR(255) NOT NULL,
  type VARCHAR(5) NOT NULL DEFAULT 'avant' CHECK (type IN ('avant','apres')),
  date_ajout TIMESTAMP NOT NULL DEFAULT now()
);

CREATE TABLE commentaire (
  id_commentaire SERIAL PRIMARY KEY,
  id_signalement INTEGER NOT NULL REFERENCES signalement(id_signalement),
  id_utilisateur INTEGER NOT NULL REFERENCES utilisateur(id_utilisateur),
  texte VARCHAR(500) NOT NULL,
  visibilite VARCHAR(10) NOT NULL DEFAULT 'public' CHECK (visibilite IN ('public','interne')),
  date_commentaire TIMESTAMP NOT NULL DEFAULT now()
);

CREATE TABLE confirmation (
  id_utilisateur INTEGER NOT NULL REFERENCES utilisateur(id_utilisateur),
  id_signalement INTEGER NOT NULL REFERENCES signalement(id_signalement),
  date_confirmation TIMESTAMP NOT NULL DEFAULT now(),
  PRIMARY KEY (id_utilisateur, id_signalement)
);

CREATE TABLE intervention (
  id_intervention SERIAL PRIMARY KEY,
  id_signalement INTEGER NOT NULL REFERENCES signalement(id_signalement),
  id_equipe INTEGER NOT NULL REFERENCES equipe(id_equipe),
  date_prevue DATE,
  date_debut TIMESTAMP,
  date_fin TIMESTAMP,
  statut VARCHAR(15) NOT NULL DEFAULT 'Pris en charge',
  remarques TEXT
);

CREATE TABLE historique_statut (
  id_historique SERIAL PRIMARY KEY,
  id_signalement INTEGER NOT NULL REFERENCES signalement(id_signalement),
  id_utilisateur INTEGER NOT NULL REFERENCES utilisateur(id_utilisateur),
  ancien_statut VARCHAR(15),
  nouveau_statut VARCHAR(15) NOT NULL,
  motif VARCHAR(300),
  date_changement TIMESTAMP NOT NULL DEFAULT now()
);

CREATE TABLE notification (
  id_notification SERIAL PRIMARY KEY,
  id_utilisateur INTEGER NOT NULL REFERENCES utilisateur(id_utilisateur),
  id_signalement INTEGER NOT NULL REFERENCES signalement(id_signalement),
  message VARCHAR(300) NOT NULL,
  canal VARCHAR(12) NOT NULL DEFAULT 'application' CHECK (canal IN ('application','email','sms')),
  lu BOOLEAN NOT NULL DEFAULT FALSE,
  date_envoi TIMESTAMP NOT NULL DEFAULT now()
);

CREATE TABLE journal_action (
  id_journal SERIAL PRIMARY KEY,
  id_utilisateur INTEGER NOT NULL REFERENCES utilisateur(id_utilisateur),
  action VARCHAR(60) NOT NULL,
  objet VARCHAR(60),
  details TEXT,
  date_action TIMESTAMP NOT NULL DEFAULT now()
);
