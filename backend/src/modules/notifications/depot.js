const db = require('../../noyau/db');

exports.lister = async (idUtilisateur, { toutes, page, limite }) => {
  const { rows } = await db.query(
    `SELECT id_notification AS id, id_signalement AS "idSignalement", message, lu, date_envoi AS "dateEnvoi"
     FROM notification
     WHERE id_utilisateur = $1 AND canal = 'application' AND ($2 OR NOT lu)
     ORDER BY date_envoi DESC, id_notification DESC
     LIMIT $3 OFFSET $4`,
    [idUtilisateur, toutes, limite, (page - 1) * limite],
  );
  return rows;
};

exports.compterNonLues = async (idUtilisateur) => {
  const { rows } = await db.query(
    `SELECT count(*)::int AS n FROM notification WHERE id_utilisateur = $1 AND canal = 'application' AND NOT lu`,
    [idUtilisateur],
  );
  return rows[0].n;
};

// Le destinataire fait partie du filtre : on ne peut pas toucher aux notifications d'autrui
exports.marquerLue = async (id, idUtilisateur) => {
  const { rows } = await db.query(
    `UPDATE notification SET lu = TRUE
     WHERE id_notification = $1 AND id_utilisateur = $2 AND canal = 'application'
     RETURNING id_notification AS id, lu`,
    [id, idUtilisateur],
  );
  return rows[0];
};
