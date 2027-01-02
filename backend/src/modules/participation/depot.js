const db = require('../../noyau/db');

exports.verrouiller = async (client, id) => (await client.query(
  'SELECT id_utilisateur AS "idUtilisateur", statut FROM signalement WHERE id_signalement = $1 FOR UPDATE', [id])).rows[0];

// Renvoie false si la personne a déjà confirmé : la clé primaire garantit RG-06
exports.confirmer = async (client, idSignalement, idUtilisateur) => (await client.query(
  'INSERT INTO confirmation (id_utilisateur, id_signalement) VALUES ($1, $2) ON CONFLICT DO NOTHING',
  [idUtilisateur, idSignalement])).rowCount === 1;

exports.incrementer = async (client, id) => (await client.query(
  `UPDATE signalement SET nb_confirmations = nb_confirmations + 1 WHERE id_signalement = $1
   RETURNING id_signalement AS id, nb_confirmations AS "nbConfirmations"`, [id])).rows[0];

exports.commenter = async ({ idSignalement, idUtilisateur, texte, visibilite }) => (await db.query(
  `INSERT INTO commentaire (id_signalement, id_utilisateur, texte, visibilite) VALUES ($1, $2, $3, $4)
   RETURNING id_commentaire AS id, texte, visibilite, date_commentaire AS date`,
  [idSignalement, idUtilisateur, texte, visibilite])).rows[0];

// RG-10 : les commentaires internes sont filtrés ici. RG-11 : le nom n'est transmis qu'au personnel
exports.listerCommentaires = async (idSignalement, { personnel, idLecteur, page, limite }) => (await db.query(
  `SELECT k.id_commentaire AS id, k.texte, k.visibilite, k.date_commentaire AS date, u.role AS "roleAuteur",
          CASE WHEN $2::boolean THEN u.nom END AS auteur, COALESCE(k.id_utilisateur = $3::int, FALSE) AS "estAuteur",
          count(*) OVER ()::int AS total
   FROM commentaire k JOIN utilisateur u USING (id_utilisateur)
   WHERE k.id_signalement = $1 AND (k.visibilite = 'public' OR $2::boolean)
   ORDER BY k.date_commentaire, k.id_commentaire LIMIT $4 OFFSET $5`,
  [idSignalement, personnel, idLecteur ?? null, limite, (page - 1) * limite])).rows;
