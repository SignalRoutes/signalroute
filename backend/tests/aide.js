// Outils communs aux tests : crée des données isolées et les supprime ensuite.
const jwt = require('jsonwebtoken');
const request = require('supertest');
const app = require('../src/app');
const db = require('../src/noyau/db');

module.exports = function preparer(prefixe) {
  const suffixe = `${prefixe}${Date.now()}`;
  const comptes = {};
  const ligne = async (sql, valeurs) => (await db.query(sql, valeurs)).rows[0];
  const contexte = {
    db, suffixe, comptes, ligne,
    creerCompte: async (nom, role) => {
      comptes[nom] = (await ligne(
        `INSERT INTO utilisateur (nom, email, mot_de_passe_hash, role) VALUES ($1, $2, 'x', $3) RETURNING id_utilisateur AS id`,
        [nom, `${nom}-${suffixe}@exemple.cm`, role],
      )).id;
    },
    creerCategorie: async () => {
      contexte.idCategorie = (await ligne('INSERT INTO categorie (nom) VALUES ($1) RETURNING id_categorie AS id', [suffixe])).id;
    },
    creerSignalement: async ({ auteur = 'citoyen', statut = 'Nouveau', lon = 11.5, lat = 3.86, gravite = 'moyenne' } = {}) => (await ligne(
      `INSERT INTO signalement (id_utilisateur, id_categorie, position, statut, gravite)
       VALUES ($1, $2, ST_SetSRID(ST_MakePoint($3, $4), 4326)::geography, $5, $6) RETURNING id_signalement AS id`,
      [comptes[auteur], contexte.idCategorie, lon, lat, statut, gravite],
    )).id,
    appel: (methode, chemin, nom) => {
      const requete = request(app)[methode](`/api${chemin}`);
      if (!nom) return requete;
      const jeton = jwt.sign({}, process.env.JWT_SECRET, { subject: String(comptes[nom]), expiresIn: '5m' });
      return requete.set('Authorization', `Bearer ${jeton}`);
    },
    nettoyer: async () => {
      const ids = Object.values(comptes);
      for (const table of ['notification', 'historique_statut', 'confirmation', 'intervention']) {
        await db.query(
          `DELETE FROM ${table} WHERE id_signalement IN (SELECT id_signalement FROM signalement WHERE id_categorie = $1)`,
          [contexte.idCategorie],
        );
      }
      await db.query('DELETE FROM signalement WHERE id_categorie = $1', [contexte.idCategorie]);
      await db.query('DELETE FROM categorie WHERE id_categorie = $1', [contexte.idCategorie]);
      await db.query('DELETE FROM journal_action WHERE id_utilisateur = ANY($1)', [ids]);
      await db.query('UPDATE equipe SET id_responsable = NULL WHERE id_responsable = ANY($1)', [ids]);
      await db.query('DELETE FROM utilisateur WHERE id_utilisateur = ANY($1)', [ids]);
    },
  };
  return contexte;
};
