// Outils communs aux tests du rôle 4 : données isolées, supprimées à la fin.
const fs = require('fs');
const os = require('os');
const path = require('path');
const jwt = require('jsonwebtoken');
const request = require('supertest');
const app = require('../src/app');
const db = require('../src/noyau/db');

module.exports = function preparer(prefixe) {
  const suffixe = `${prefixe}${Date.now()}`;
  const comptes = {};
  const dossierPhotos = fs.mkdtempSync(path.join(os.tmpdir(), 'signalroute-'));
  process.env.DOSSIER_PHOTOS = dossierPhotos;
  const ligne = async (sql, valeurs) => (await db.query(sql, valeurs)).rows[0];
  const t = {
    db, suffixe, comptes, dossierPhotos, ligne,
    email: (nom) => `${nom}-${suffixe}@exemple.cm`.toLowerCase(),
    fichiers: () => fs.readdirSync(dossierPhotos),
    creerCompte: async (nom, role) => {
      comptes[nom] = (await ligne(
        `INSERT INTO utilisateur (nom, email, mot_de_passe_hash, role) VALUES ($1, $2, 'x', $3) RETURNING id_utilisateur AS id`,
        [nom, t.email(nom), role])).id;
    },
    creerCategorie: async () => {
      t.idCategorie = (await ligne('INSERT INTO categorie (nom) VALUES ($1) RETURNING id_categorie AS id', [suffixe])).id;
    },
    creerSignalement: async ({ auteur = 'citoyen', statut = 'Nouveau', lon = 11.5, lat = 3.86, adresse = null } = {}) => (await ligne(
      `INSERT INTO signalement (id_utilisateur, id_categorie, position, statut, adresse)
       VALUES ($1, $2, ST_SetSRID(ST_MakePoint($3, $4), 4326)::geography, $5, $6) RETURNING id_signalement AS id`,
      [comptes[auteur], t.idCategorie, lon, lat, statut, adresse])).id,
    appel: (methode, chemin, nom) => {
      const requete = request(app)[methode](`/api${chemin}`);
      if (!nom) return requete;
      const jeton = jwt.sign({}, process.env.JWT_SECRET, { subject: String(comptes[nom]), expiresIn: '5m' });
      return requete.set('Authorization', `Bearer ${jeton}`);
    },
    viderSignalements: async () => {
      for (const table of ['notification', 'historique_statut', 'confirmation', 'commentaire', 'photo']) {
        await db.query(
          `DELETE FROM ${table} WHERE id_signalement IN (SELECT id_signalement FROM signalement WHERE id_categorie = $1)`, [t.idCategorie]);
      }
      await db.query('DELETE FROM signalement WHERE id_categorie = $1', [t.idCategorie]);
    },
    terminer: async () => {
      if (t.idCategorie) {
        await t.viderSignalements();
        await db.query('DELETE FROM categorie WHERE id_categorie = $1', [t.idCategorie]);
      }
      const ids = Object.values(comptes);
      await db.query('DELETE FROM journal_action WHERE id_utilisateur = ANY($1)', [ids]);
      await db.query('UPDATE equipe SET id_responsable = NULL WHERE id_responsable = ANY($1)', [ids]);
      await db.query('DELETE FROM utilisateur WHERE id_utilisateur = ANY($1)', [ids]);
      fs.rmSync(dossierPhotos, { recursive: true });
      await db.end();
    },
  };
  return t;
};
