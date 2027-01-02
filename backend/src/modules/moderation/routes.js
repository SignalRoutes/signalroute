const router = require('express').Router();
const { authentifier, autoriser } = require('../../noyau/securite');
const controleur = require('./controleur');

router.patch('/signalements/:id/validation', authentifier, autoriser('agent', 'administrateur'), controleur.examiner);

module.exports = router;
