const router = require('express').Router();
const { rateLimit } = require('express-rate-limit');
const controleur = require('./controleur');

const limiteConnexion = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  message: { code: 'TROP_DE_TENTATIVES', message: 'Trop de tentatives, réessayez plus tard' },
});

router.post('/auth/inscription', controleur.inscription);
router.post('/auth/connexion', limiteConnexion, controleur.connexion);

module.exports = router;
