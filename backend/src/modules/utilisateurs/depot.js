const db = require('../../noyau/db');

const COLONNES = `id_utilisateur AS id, nom, email, telephone, role, statut_compte AS statut, id_equipe AS "idEquipe", date_creation AS "dateCreation"`;

exports.lister = async ({ role, statut, recherche, page, limite }) => (await db.query(
  `SELECT ${COLONNES}, count(*) OVER ()::int AS total FROM utilisateur
   WHERE ($1::text IS NULL OR role = $1) AND ($2::text IS NULL OR statut_compte = $2)
     AND ($3::text IS NULL OR strpos(lower(nom || ' ' || email), lower($3)) > 0)
   ORDER BY nom, id_utilisateur LIMIT $4 OFFSET $5`,
  [role ?? null, statut ?? null, recherche ?? null, limite, (page - 1) * limite])).rows;

exports.creer = async (client, { nom, email, telephone, hash, role, idEquipe }) => (await client.query(
  `INSERT INTO utilisateur (nom, email, telephone, mot_de_passe_hash, role, id_equipe) VALUES ($1, $2, $3, $4, $5, $6) RETURNING ${COLONNES}`,
  [nom, email, telephone ?? null, hash, role, idEquipe ?? null])).rows[0];

exports.verrouiller = async (client, id) => (await client.query(
  `SELECT ${COLONNES} FROM utilisateur WHERE id_utilisateur = $1 FOR UPDATE`, [id])).rows[0];

exports.enregistrer = async (client, { id, nom, telephone, role, statut, idEquipe }) => {
  const { rows } = await client.query(
    `UPDATE utilisateur SET nom = $2, telephone = $3, role = $4, statut_compte = $5, id_equipe = $6
     WHERE id_utilisateur = $1 RETURNING ${COLONNES}`,
    [id, nom, telephone, role, statut, idEquipe]);
  // Qui quitte une équipe cesse de la diriger
  await client.query('UPDATE equipe SET id_responsable = NULL WHERE id_responsable = $1 AND id_equipe IS DISTINCT FROM $2', [id, idEquipe]);
  return rows[0];
};
