const router = require('express').Router();
const { authentifier } = require('../../noyau/securite');
const controleur = require('./controleur');

router.get('/notifications', authentifier, controleur.lister);
router.patch('/notifications/:id', authentifier, controleur.marquerLue);

module.exports = router;
