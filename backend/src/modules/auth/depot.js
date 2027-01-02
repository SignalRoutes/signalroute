const db = require('../../noyau/db');

exports.creer = async ({ nom, email, telephone, hash }) => {
  const { rows } = await db.query(
    `INSERT INTO utilisateur (nom, email, telephone, mot_de_passe_hash, role)
     VALUES ($1, $2, $3, $4, 'citoyen')
     RETURNING id_utilisateur AS id, nom, email, role`,
    [nom, email, telephone ?? null, hash],
  );
  return rows[0];
};

exports.trouverParEmail = async (email) => {
  const { rows } = await db.query(
    'SELECT id_utilisateur, mot_de_passe_hash, role, statut_compte FROM utilisateur WHERE email = $1',
    [email],
  );
  return rows[0];
};

exports.trouverParId = async (id) => {
  const { rows } = await db.query(
    'SELECT id_utilisateur, mot_de_passe_hash, statut_compte FROM utilisateur WHERE id_utilisateur = $1',
    [id],
  );
  return rows[0];
};

// L'ancien hash fait partie du filtre : deux utilisations simultanées du même lien ne passent pas
exports.changerMotDePasse = async (id, ancienHash, hash) => {
  const { rowCount } = await db.query(
    'UPDATE utilisateur SET mot_de_passe_hash = $3 WHERE id_utilisateur = $1 AND mot_de_passe_hash = $2',
    [id, ancienHash, hash],
  );
  return rowCount === 1;
};
