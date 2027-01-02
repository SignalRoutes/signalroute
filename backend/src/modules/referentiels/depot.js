const db = require('../../noyau/db');

const CATEGORIE = 'id_categorie AS id, nom, description';
const ZONE = 'id_zone AS id, nom, ST_AsGeoJSON(limites)::json AS limites';
const un = async (client, sql, valeurs) => (await client.query(sql, valeurs)).rows[0];

exports.listerCategories = async () => (await db.query(`SELECT ${CATEGORIE} FROM categorie ORDER BY id_categorie`)).rows;
exports.creerCategorie = (client, { nom, description }) => un(client,
  `INSERT INTO categorie (nom, description) VALUES ($1, $2) RETURNING ${CATEGORIE}`, [nom, description ?? null]);
exports.modifierCategorie = (client, id, { nom, description }) => un(client,
  `UPDATE categorie SET nom = COALESCE($2, nom), description = COALESCE($3, description)
   WHERE id_categorie = $1 RETURNING ${CATEGORIE}`, [id, nom ?? null, description ?? null]);

exports.listerZones = async () => (await db.query(`SELECT ${ZONE} FROM zone ORDER BY nom, id_zone`)).rows;
exports.polygoneValide = async (client, limites) => (await un(client,
  'SELECT ST_IsValid(ST_GeomFromGeoJSON($1)) AS valide', [JSON.stringify(limites)])).valide;
exports.creerZone = (client, { nom, limites }) => un(client,
  `INSERT INTO zone (nom, limites) VALUES ($1, ST_GeomFromGeoJSON($2)::geography) RETURNING ${ZONE}`,
  [nom, JSON.stringify(limites)]);
exports.modifierZone = (client, id, { nom, limites }) => un(client,
  `UPDATE zone SET nom = COALESCE($2, nom), limites = COALESCE(ST_GeomFromGeoJSON($3)::geography, limites)
   WHERE id_zone = $1 RETURNING ${ZONE}`, [id, nom ?? null, limites ? JSON.stringify(limites) : null]);

const EQUIPES = `
  SELECT e.id_equipe AS id, e.nom, e.id_responsable AS "idResponsable",
         COALESCE((SELECT json_agg(json_build_object('id', u.id_utilisateur, 'nom', u.nom) ORDER BY u.nom)
                   FROM utilisateur u WHERE u.id_equipe = e.id_equipe), '[]') AS membres
  FROM equipe e`;
exports.listerEquipes = async () => (await db.query(`${EQUIPES} ORDER BY e.nom, e.id_equipe`)).rows;
exports.lireEquipe = (client, id) => un(client, `${EQUIPES} WHERE e.id_equipe = $1`, [id]);
exports.creerEquipe = async (client, nom) => (await un(client,
  'INSERT INTO equipe (nom) VALUES ($1) RETURNING id_equipe AS id', [nom])).id;
exports.verrouillerEquipe = (client, id) => un(client,
  'SELECT id_responsable AS "idResponsable" FROM equipe WHERE id_equipe = $1 FOR UPDATE', [id]);
exports.modifierEquipe = (client, id, { nom, idResponsable }) => client.query(
  'UPDATE equipe SET nom = COALESCE($2, nom), id_responsable = $3 WHERE id_equipe = $1', [id, nom ?? null, idResponsable]);
// Renvoie le nombre de membres affectés : inférieur à la demande si l'un d'eux n'est pas agent
exports.fixerMembres = async (client, id, membres) => {
  await client.query('UPDATE utilisateur SET id_equipe = NULL WHERE id_equipe = $1 AND id_utilisateur <> ALL($2)', [id, membres]);
  const { rowCount } = await client.query(
    `UPDATE utilisateur SET id_equipe = $1 WHERE id_utilisateur = ANY($2) AND role = 'agent'`, [id, membres]);
  return rowCount;
};

exports.listerJournal = async ({ utilisateur, du, au, page, limite }) => (await db.query(
  `SELECT j.id_journal AS id, j.id_utilisateur AS "idUtilisateur", u.nom AS utilisateur, j.action, j.objet, j.details,
          j.date_action AS date, count(*) OVER ()::int AS total
   FROM journal_action j JOIN utilisateur u USING (id_utilisateur)
   WHERE ($1::int IS NULL OR j.id_utilisateur = $1)
     AND ($2::date IS NULL OR j.date_action >= $2::date) AND ($3::date IS NULL OR j.date_action < $3::date + 1)
   ORDER BY j.date_action DESC, j.id_journal DESC LIMIT $4 OFFSET $5`,
  [utilisateur ?? null, du ?? null, au ?? null, limite, (page - 1) * limite],
)).rows;
