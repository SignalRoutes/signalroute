const router = require('express').Router();
const { authentifier } = require('../../noyau/securite');
const { authentifierSiPresent } = require('../signalements/acces');
const controleur = require('./controleur');

router.post('/signalements/:id/confirmations', authentifier, controleur.confirmer);
router.get('/signalements/:id/commentaires', authentifierSiPresent, controleur.listerCommentaires);
router.post('/signalements/:id/commentaires', authentifier, controleur.commenter);

module.exports = router;
