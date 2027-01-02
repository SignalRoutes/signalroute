const db = require('../../noyau/db');

exports.fixerGravite = (client, id, gravite) =>
  client.query('UPDATE signalement SET gravite = $1 WHERE id_signalement = $2', [gravite, id]);

exports.resume = async (client, id) => {
  const { rows } = await client.query(
    'SELECT id_signalement AS id, statut, gravite FROM signalement WHERE id_signalement = $1',
    [id],
  );
  return rows[0];
};

// F-20 : plus le score est élevé, plus le signalement est prioritaire (de 15 à 55)
const PRIORITE = `(CASE s.gravite WHEN 'urgente' THEN 30 WHEN 'moyenne' THEN 20 ELSE 10 END
  + 5 * LEAST(s.frequentation, 3) + LEAST(s.nb_confirmations, 10))`;
const TRIS = { priorite: `${PRIORITE} DESC, s.date_creation`, date: 's.date_creation DESC' };

exports.verrouiller = async (client, ids) => {
  // Toujours dans le même ordre, pour que deux fusions croisées ne se bloquent pas
  const { rows } = await client.query(
    `SELECT id_signalement AS id, id_utilisateur AS "idUtilisateur", statut FROM signalement
     WHERE id_signalement = ANY($1) ORDER BY id_signalement FOR UPDATE`,
    [ids],
  );
  return rows;
};

exports.fixerPriorite = async (client, id, { gravite, frequentation }) => {
  const { rows } = await client.query(
    `UPDATE signalement s SET gravite = COALESCE($2, gravite), frequentation = COALESCE($3, frequentation)
     WHERE id_signalement = $1 RETURNING id_signalement AS id, gravite, frequentation`,
    [id, gravite ?? null, frequentation ?? null],
  );
  const score = await client.query(`SELECT ${PRIORITE} AS priorite FROM signalement s WHERE id_signalement = $1`, [id]);
  return { ...rows[0], ...score.rows[0] };
};

exports.rattacher = async (client, idPrincipal, idAuteurPrincipal, doublons) => {
  // Les doublons déjà rattachés à l'un des doublons suivent vers le signalement principal
  await client.query(
    `UPDATE signalement SET id_signalement_principal = $1
     WHERE id_signalement = ANY($2) OR id_signalement_principal = ANY($2)`,
    [idPrincipal, doublons],
  );
  // RG-06 : une personne ne compte qu'une fois, et l'auteur ne confirme pas son propre signalement
  const { rowCount } = await client.query(
    `INSERT INTO confirmation (id_utilisateur, id_signalement)
     SELECT DISTINCT id_utilisateur, $1::int FROM confirmation WHERE id_signalement = ANY($2) AND id_utilisateur <> $3
     ON CONFLICT DO NOTHING`,
    [idPrincipal, doublons, idAuteurPrincipal],
  );
  const { rows } = await client.query(
    `UPDATE signalement SET nb_confirmations = nb_confirmations + $2 WHERE id_signalement = $1
     RETURNING id_signalement AS id, statut, nb_confirmations AS "nbConfirmations"`,
    [idPrincipal, rowCount],
  );
  return rows[0];
};

exports.envoyerMessage = async (client, { idUtilisateur, idSignalement, message }) => {
  const { rows } = await client.query(
    `INSERT INTO notification (id_utilisateur, id_signalement, message) VALUES ($1, $2, $3)
     RETURNING id_notification AS id, message`,
    [idUtilisateur, idSignalement, message],
  );
  return rows[0];
};

// F-16. Doublons potentiels : même catégorie, à moins de 50 m, encore ouverts (RG-05)
exports.lister = async ({ statut, categorie, gravite, zone, du, au, tri, page, limite }) => {
  const { rows } = await db.query(
    `SELECT s.id_signalement AS id, c.nom AS categorie, z.nom AS zone, s.description, s.adresse, s.statut, s.gravite,
            s.frequentation, s.nb_confirmations AS "nbConfirmations", ${PRIORITE} AS priorite,
            s.date_creation AS "dateCreation", s.id_signalement_principal AS "idPrincipal",
            ST_Y(s.position::geometry) AS latitude, ST_X(s.position::geometry) AS longitude,
            ARRAY(SELECT d.id_signalement FROM signalement d
                  WHERE d.id_signalement <> s.id_signalement AND d.id_categorie = s.id_categorie
                    AND d.statut NOT IN ('Resolu', 'Rejete', 'Annule') AND s.statut NOT IN ('Resolu', 'Rejete', 'Annule')
                    AND ST_DWithin(d.position, s.position, 50) ORDER BY 1) AS "doublonsPotentiels",
            count(*) OVER ()::int AS total
     FROM signalement s JOIN categorie c USING (id_categorie) LEFT JOIN zone z ON z.id_zone = s.id_zone
     WHERE s.date_archivage IS NULL
       AND ($1::text IS NULL OR s.statut = $1) AND ($2::int IS NULL OR s.id_categorie = $2)
       AND ($3::text IS NULL OR s.gravite = $3) AND ($4::int IS NULL OR s.id_zone = $4)
       AND ($5::date IS NULL OR s.date_creation >= $5::date) AND ($6::date IS NULL OR s.date_creation < $6::date + 1)
     ORDER BY ${TRIS[tri]}, s.id_signalement LIMIT $7 OFFSET $8`,
    [statut ?? null, categorie ?? null, gravite ?? null, zone ?? null, du ?? null, au ?? null, limite, (page - 1) * limite],
  );
  return rows;
};
