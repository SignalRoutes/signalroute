// Format unique des erreurs : { code, message, details } (section 5.5)
class ErreurApi extends Error {
  constructor(statut, code, message, details) {
    super(message);
    Object.assign(this, { statut, code, details });
  }
}

function gestionErreurs(err, req, res, next) {
  if (err instanceof ErreurApi) {
    return res.status(err.statut).json({ code: err.code, message: err.message, details: err.details });
  }
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ code: 'JSON_INVALIDE', message: 'Corps de requête illisible' });
  }
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ code: 'REQUETE_TROP_LOURDE', message: 'Requête trop volumineuse' });
  }
  console.error(err);
  res.status(500).json({ code: 'ERREUR_SERVEUR', message: 'Une erreur est survenue' });
}

module.exports = { ErreurApi, gestionErreurs };
