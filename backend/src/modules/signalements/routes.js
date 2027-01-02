const router = require('express').Router();
const { rateLimit, ipKeyGenerator } = require('express-rate-limit');
const { authentifier, autoriser } = require('../../noyau/securite');
const { authentifierSiPresent, citoyenOuInvite } = require('./acces');
const { recevoir } = require('./photos');
const controleur = require('./controleur');

const citoyen = [authentifier, autoriser('citoyen')];
// Spam (tableau 31), par heure : 10 signalements par compte, 3 par adresse IP sans compte. Les essais refusés ne comptent pas
const limiteCreation = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: (req) => (req.utilisateur.invite ? 3 : 10),
  keyGenerator: (req) => (req.utilisateur.invite ? `ip-${ipKeyGenerator(req.ip)}` : `compte-${req.utilisateur.id}`),
  requestWasSuccessful: (req, res) => res.statusCode === 201,
  skipFailedRequests: true,
  message: { code: 'TROP_DE_SIGNALEMENTS', message: 'Trop de signalements envoyés, réessayez plus tard' },
});

router.post('/signalements', citoyenOuInvite, limiteCreation, recevoir, controleur.creer);
router.get('/signalements', controleur.lister);
router.get('/signalements/proches', authentifier, controleur.proches); // avant /:id
router.get('/signalements/:id', authentifierSiPresent, controleur.lire);
router.put('/signalements/:id', citoyen, controleur.modifier);
router.delete('/signalements/:id', citoyen, controleur.annuler);
router.get('/moi/signalements', citoyen, controleur.listerMiens);
router.get('/photos/:id', authentifierSiPresent, controleur.photo);

module.exports = router;
