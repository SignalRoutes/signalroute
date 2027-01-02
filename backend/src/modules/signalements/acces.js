const db = require('../../noyau/db');
const { ErreurApi } = require('../../noyau/erreurs');
const { authentifier, autoriser } = require('../../noyau/securite');

// F-05 : sans jeton, le signalement est rattaché au compte invité, s'il existe et n'est pas suspendu
exports.citoyenOuInvite = [
  async (req, res, next) => {
    if (req.headers.authorization) return authentifier(req, res, next);
    const { rows } = await db.query(
      `SELECT id_utilisateur AS id FROM utilisateur WHERE email = 'invite@signalroute.invalid' AND statut_compte = 'actif'`);
    if (!rows[0]) throw new ErreurApi(401, 'NON_AUTHENTIFIE', 'Authentification requise');
    req.utilisateur = { id: rows[0].id, role: 'citoyen', invite: true };
    return next();
  },
  autoriser('citoyen'),
];

// La carte et les fiches sont publiques, mais l'auteur et le personnel voient davantage
exports.authentifierSiPresent = (req, res, next) => (req.headers.authorization ? authentifier(req, res, next) : next());

exports.estPersonnel = (utilisateur) => ['agent', 'administrateur'].includes(utilisateur?.role);
