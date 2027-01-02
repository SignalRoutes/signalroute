const db = require('../../noyau/db');
const { estPersonnel } = require('./acces');

const POINT = (lon, lat) => `ST_SetSRID(ST_MakePoint(${lon}, ${lat}), 4326)::geography`;
const ZONE = (lon, lat) => `(SELECT id_zone FROM zone WHERE ST_Covers(limites, ${POINT(lon, lat)}) ORDER BY id_zone LIMIT 1)`;
const POSITION = 'ST_Y(s.position::geometry) AS latitude, ST_X(s.position::geometry) AS longitude';
// Un signalement rejeté ou annulé n'est visible que par son auteur ($2) et le personnel ($3)
const VISIBLE = `(s.statut NOT IN ('Rejete', 'Annule') OR s.id_utilisateur = $2::int OR $3::boolean)`;
const lecteur = (utilisateur) => [utilisateur?.id ?? null, estPersonnel(utilisateur)];

// RG-05 : même catégorie, à moins de 50 m, encore ouvert
exports.proches = async ({ idCategorie, latitude, longitude }) => (await db.query(
  `SELECT s.id_signalement AS id, s.description, s.adresse, s.statut, s.nb_confirmations AS "nbConfirmations", ${POSITION},
          round(ST_Distance(s.position, ${POINT('$2', '$3')}))::int AS distance
   FROM signalement s
   WHERE s.id_categorie = $1 AND s.statut NOT IN ('Resolu', 'Rejete', 'Annule')
     AND ST_DWithin(s.position, ${POINT('$2', '$3')}, 50)
   ORDER BY distance, s.id_signalement LIMIT 10`,
  [idCategorie, longitude, latitude],
)).rows;

exports.creer = async (client, { idUtilisateur, idCategorie, description, gravite, latitude, longitude, adresse }) => {
  const { rows } = await client.query(
    `INSERT INTO signalement (id_utilisateur, id_categorie, id_zone, description, gravite, position, adresse)
     VALUES ($1, $2, ${ZONE('$5', '$6')}, $3, $4, ${POINT('$5', '$6')}, $7)
     RETURNING id_signalement AS id, statut`,
    [idUtilisateur, idCategorie, description ?? null, gravite, longitude, latitude, adresse ?? null],
  );
  return rows[0];
};

exports.ajouterPhoto = (client, idSignalement, fichier) => client.query(
  `INSERT INTO photo (id_signalement, chemin_fichier, type) VALUES ($1, $2, 'avant')`, [idSignalement, fichier]);

exports.tracer = (client, { idSignalement, idUtilisateur, ancien, nouveau }) => client.query(
  `INSERT INTO historique_statut (id_signalement, id_utilisateur, ancien_statut, nouveau_statut) VALUES ($1, $2, $3, $4)`,
  [idSignalement, idUtilisateur, ancien, nouveau]);

exports.verrouiller = async (client, id) => (await client.query(
  'SELECT id_utilisateur AS "idUtilisateur", statut FROM signalement WHERE id_signalement = $1 FOR UPDATE', [id])).rows[0];

exports.modifier = (client, id, { idCategorie, description, gravite, latitude, longitude, adresse }) => client.query(
  `UPDATE signalement SET
     id_categorie = COALESCE($2, id_categorie), description = COALESCE($3, description),
     gravite = COALESCE($4, gravite), adresse = COALESCE($5, adresse),
     position = CASE WHEN $6::float8 IS NULL THEN position ELSE ${POINT('$6::float8', '$7::float8')} END,
     id_zone = CASE WHEN $6::float8 IS NULL THEN id_zone ELSE ${ZONE('$6::float8', '$7::float8')} END
   WHERE id_signalement = $1`,
  [id, idCategorie ?? null, description ?? null, gravite ?? null, adresse ?? null, longitude ?? null, latitude ?? null]);

exports.annuler = async (client, id, idUtilisateur) => {
  await client.query(`UPDATE signalement SET statut = 'Annule' WHERE id_signalement = $1`, [id]);
  await client.query('INSERT INTO notification (id_utilisateur, id_signalement, message) VALUES ($1, $2, $3)',
    [idUtilisateur, id, `Votre signalement n°${id} a été annulé.`]);
};

exports.estVisible = async (id, utilisateur) => (await db.query(
  `SELECT 1 FROM signalement s WHERE s.id_signalement = $1 AND ${VISIBLE}`, [id, ...lecteur(utilisateur)])).rowCount === 1;

// RG-11 : l'identité de l'auteur n'est transmise qu'au personnel
exports.lire = async (id, utilisateur) => (await db.query(
  `SELECT s.id_signalement AS id, s.id_categorie AS "idCategorie", c.nom AS categorie, z.nom AS zone, s.description, s.gravite,
          s.adresse, s.statut, s.nb_confirmations AS "nbConfirmations", s.date_creation AS "dateCreation", ${POSITION},
          s.id_signalement_principal AS "idPrincipal",
          COALESCE(s.id_utilisateur = $2::int, FALSE) AS "estAuteur",
          EXISTS (SELECT 1 FROM confirmation k WHERE k.id_signalement = s.id_signalement AND k.id_utilisateur = $2::int) AS "dejaConfirme",
          CASE WHEN $3::boolean THEN json_build_object('id', u.id_utilisateur, 'nom', u.nom) END AS auteur,
          COALESCE((SELECT json_agg(json_build_object('id', p.id_photo, 'type', p.type, 'url', '/api/photos/' || p.id_photo) ORDER BY p.id_photo)
                    FROM photo p WHERE p.id_signalement = s.id_signalement), '[]') AS photos,
          COALESCE((SELECT json_agg(json_build_object('statut', h.nouveau_statut, 'motif', h.motif, 'date', h.date_changement) ORDER BY h.id_historique)
                    FROM historique_statut h WHERE h.id_signalement = s.id_signalement), '[]') AS historique
   FROM signalement s JOIN categorie c USING (id_categorie) JOIN utilisateur u ON u.id_utilisateur = s.id_utilisateur
   LEFT JOIN zone z ON z.id_zone = s.id_zone
   WHERE s.id_signalement = $1 AND ${VISIBLE}`,
  [id, ...lecteur(utilisateur)],
)).rows[0];

exports.photo = async (id, utilisateur) => (await db.query(
  `SELECT p.chemin_fichier AS fichier FROM photo p JOIN signalement s USING (id_signalement) WHERE p.id_photo = $1 AND ${VISIBLE}`,
  [id, ...lecteur(utilisateur)],
)).rows[0];

exports.lister = async ({ statut, categorie, gravite, zone, du, au, recherche, emprise, page, limite }) => (await db.query(
  `SELECT s.id_signalement AS id, s.id_categorie AS "idCategorie", c.nom AS categorie, s.description, s.gravite, s.adresse, s.statut,
          s.nb_confirmations AS "nbConfirmations", s.date_creation AS "dateCreation", ${POSITION}, count(*) OVER ()::int AS total
   FROM signalement s JOIN categorie c USING (id_categorie)
   WHERE s.date_archivage IS NULL AND s.statut NOT IN ('Rejete', 'Annule')
     AND ($1::text IS NULL OR s.statut = $1) AND ($2::int IS NULL OR s.id_categorie = $2)
     AND ($3::text IS NULL OR s.gravite = $3) AND ($4::int IS NULL OR s.id_zone = $4)
     AND ($5::date IS NULL OR s.date_creation >= $5::date) AND ($6::date IS NULL OR s.date_creation < $6::date + 1)
     AND ($7::text IS NULL OR strpos(lower(s.adresse), lower($7)) > 0)
     AND ($8::float8[] IS NULL OR s.position::geometry && ST_MakeEnvelope(($8::float8[])[1], ($8::float8[])[2], ($8::float8[])[3], ($8::float8[])[4], 4326))
   ORDER BY s.date_creation DESC, s.id_signalement DESC LIMIT $9 OFFSET $10`,
  [statut ?? null, categorie ?? null, gravite ?? null, zone ?? null, du ?? null, au ?? null, recherche ?? null, emprise ?? null,
    limite, (page - 1) * limite],
)).rows;

exports.listerDe = async (idUtilisateur, { statut, page, limite }) => (await db.query(
  `SELECT s.id_signalement AS id, c.nom AS categorie, s.description, s.gravite, s.adresse, s.statut,
          s.nb_confirmations AS "nbConfirmations", s.date_creation AS "dateCreation", ${POSITION}, count(*) OVER ()::int AS total
   FROM signalement s JOIN categorie c USING (id_categorie)
   WHERE s.id_utilisateur = $1 AND ($2::text IS NULL OR s.statut = $2)
   ORDER BY s.date_creation DESC, s.id_signalement DESC LIMIT $3 OFFSET $4`,
  [idUtilisateur, statut ?? null, limite, (page - 1) * limite],
)).rows;
