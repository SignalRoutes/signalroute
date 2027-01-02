const db = require('../../noyau/db');

// Dates renvoyées en texte : convertie en Date puis en JSON, une date peut reculer d'un jour selon le fuseau
const COLONNES = `
  i.id_intervention AS id, i.id_signalement AS "idSignalement", i.id_equipe AS "idEquipe", e.nom AS equipe,
  i.statut, to_char(i.date_prevue, 'YYYY-MM-DD') AS "datePrevue", to_char(i.date_debut, 'YYYY-MM-DD') AS "dateDebut",
  to_char(i.date_fin, 'YYYY-MM-DD') AS "dateFin", i.remarques,
  (SELECT count(*) FROM photo p WHERE p.id_signalement = i.id_signalement AND p.type = 'apres'
     AND p.date_ajout >= i.date_debut) > 0 AS "photoApres"`;

exports.equipeDe = async (idUtilisateur) => {
  const { rows } = await db.query('SELECT id_equipe FROM utilisateur WHERE id_utilisateur = $1', [idUtilisateur]);
  return rows[0]?.id_equipe ?? null;
};

exports.estPassee = async (date) => (await db.query('SELECT $1::date < current_date AS passee', [date])).rows[0].passee;

exports.creer = async (client, { idSignalement, idEquipe, datePrevue }) => {
  const { rows } = await client.query(
    `INSERT INTO intervention (id_signalement, id_equipe, date_prevue, statut)
     VALUES ($1, $2, $3, 'Pris en charge') RETURNING id_intervention`,
    [idSignalement, idEquipe, datePrevue],
  );
  return rows[0].id_intervention;
};

exports.lire = async (client, id) => {
  const { rows } = await client.query(
    `SELECT ${COLONNES} FROM intervention i JOIN equipe e USING (id_equipe) WHERE i.id_intervention = $1`,
    [id],
  );
  return rows[0];
};

// FOR UPDATE : l'intervention ne change pas entre le contrôle et la mise à jour
exports.verrouiller = async (client, id) => {
  const { rows } = await client.query(
    'SELECT id_signalement, id_equipe, statut FROM intervention WHERE id_intervention = $1 FOR UPDATE',
    [id],
  );
  return rows[0];
};

exports.demarrer = (client, id, remarques) => client.query(
  `UPDATE intervention SET statut = 'En cours', date_debut = now(), remarques = COALESCE($2, remarques)
   WHERE id_intervention = $1`,
  [id, remarques ?? null],
);

// Ne modifie rien (rowCount = 0) si la date de fin est future ou antérieure au début des travaux
exports.terminer = (client, id, dateFin, remarques) => client.query(
  `UPDATE intervention SET statut = 'Resolu', date_fin = $2::date, remarques = COALESCE($3, remarques)
   WHERE id_intervention = $1 AND $2::date <= current_date
     AND (date_debut IS NULL OR $2::date >= date_debut::date)`,
  [id, dateFin, remarques ?? null],
);

// Depuis le début des travaux : après un retour en arrière (RG-04), d'anciennes photos ne prouvent plus rien
exports.compterPhotosApres = async (client, id) => {
  const { rows } = await client.query(
    `SELECT count(*)::int AS n FROM photo p JOIN intervention i USING (id_signalement)
     WHERE i.id_intervention = $1 AND p.type = 'apres' AND p.date_ajout >= i.date_debut`,
    [id],
  );
  return rows[0].n;
};

exports.ajouterPhotoApres = async (client, idSignalement, chemin) => {
  const { rows } = await client.query(
    "INSERT INTO photo (id_signalement, chemin_fichier, type) VALUES ($1, $2, 'apres') RETURNING id_photo AS id, type",
    [idSignalement, chemin],
  );
  return rows[0];
};

exports.replanifier = (client, id, datePrevue, remarques) => client.query(
  'UPDATE intervention SET date_prevue = $2, remarques = $3 WHERE id_intervention = $1',
  [id, datePrevue, remarques],
);

exports.verrouillerActives = (client, idSignalement) => client.query(
  `SELECT 1 FROM intervention WHERE id_signalement = $1 AND statut <> 'Annule' ORDER BY id_intervention FOR UPDATE`,
  [idSignalement],
);

// RG-04 : avant « Pris en charge », il n'y a plus d'équipe assignée ; l'intervention est annulée, mais conservée
exports.revenir = (client, idSignalement, statut) => client.query(
  `UPDATE intervention SET statut = $2::varchar, date_fin = NULL, date_debut = CASE WHEN $2::varchar = 'En cours' THEN date_debut END
   WHERE id_signalement = $1 AND statut <> 'Annule'`,
  [idSignalement, ['Pris en charge', 'En cours'].includes(statut) ? statut : 'Annule'],
);

exports.lister = async ({ idEquipe, statut, du, au, page, limite }) => {
  const { rows } = await db.query(
    `SELECT ${COLONNES}, c.nom AS categorie, s.gravite, s.description, s.adresse,
            count(*) OVER ()::int AS total
     FROM intervention i
     JOIN equipe e USING (id_equipe)
     JOIN signalement s ON s.id_signalement = i.id_signalement
     JOIN categorie c USING (id_categorie)
     WHERE ($1::int IS NULL OR i.id_equipe = $1) AND (i.statut = $2::text OR ($2 IS NULL AND i.statut <> 'Annule'))
       AND ($5::date IS NULL OR i.date_prevue >= $5) AND ($6::date IS NULL OR i.date_prevue <= $6)
     ORDER BY i.date_prevue, i.id_intervention
     LIMIT $3 OFFSET $4`,
    [idEquipe ?? null, statut ?? null, limite, (page - 1) * limite, du ?? null, au ?? null],
  );
  return rows;
};
