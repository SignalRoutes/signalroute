// Middlewares partagés par les deux développeurs back-end.
const jwt = require('jsonwebtoken');
const db = require('./db');
const { ErreurApi } = require('./erreurs');

async function authentifier(req, res, next) {
  const [type, jeton] = (req.headers.authorization || '').split(' ');
  if (type !== 'Bearer' || !jeton) {
    throw new ErreurApi(401, 'NON_AUTHENTIFIE', 'Authentification requise');
  }
  let contenu;
  try {
    contenu = jwt.verify(jeton, process.env.JWT_SECRET, { algorithms: ['HS256'] });
  } catch {
    throw new ErreurApi(401, 'SESSION_INVALIDE', 'Session invalide ou expirée');
  }
  // Rôle et statut relus en base : un compte suspendu est bloqué immédiatement (RG-12)
  const { rows } = await db.query(
    'SELECT id_utilisateur, role, statut_compte FROM utilisateur WHERE id_utilisateur = $1',
    [contenu.sub],
  );
  if (!rows[0] || rows[0].statut_compte !== 'actif') {
    throw new ErreurApi(401, 'COMPTE_INACTIF', 'Compte inexistant ou suspendu');
  }
  req.utilisateur = { id: rows[0].id_utilisateur, role: rows[0].role };
  next();
}

const autoriser = (...roles) => (req, res, next) => {
  if (!roles.includes(req.utilisateur.role)) {
    throw new ErreurApi(403, 'ACCES_REFUSE', 'Accès non autorisé');
  }
  next();
};

module.exports = { authentifier, autoriser };
