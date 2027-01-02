const router = require('express').Router();
const { rateLimit } = require('express-rate-limit');
const controleur = require('./controleur');

const limiteConnexion = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  message: { code: 'TROP_DE_TENTATIVES', message: 'Trop de tentatives, réessayez plus tard' },
});

// Par compte visé : complète la limite par adresse IP (force brute répartie sur plusieurs machines)
const limiteCompte = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  keyGenerator: (req) => String(req.body?.email ?? '').trim().toLowerCase().slice(0, 150),
  skipSuccessfulRequests: true,
  message: { code: 'TROP_DE_TENTATIVES', message: 'Trop de tentatives, réessayez plus tard' },
});
const limiteHoraire = (limit) => rateLimit({
  windowMs: 60 * 60 * 1000,
  limit,
  message: { code: 'TROP_DE_TENTATIVES', message: 'Trop de demandes, réessayez plus tard' },
});

router.post('/auth/inscription', limiteHoraire(20), controleur.inscription);
router.post('/auth/connexion', limiteConnexion, limiteCompte, controleur.connexion);
router.post('/auth/verification', limiteHoraire(20), controleur.verification);
router.post('/auth/mot-de-passe', limiteHoraire(10), controleur.motDePasse);

module.exports = router;
