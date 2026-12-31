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
