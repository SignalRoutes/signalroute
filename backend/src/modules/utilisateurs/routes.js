const router = require('express').Router();
const { authentifier, autoriser } = require('../../noyau/securite');
const controleur = require('./controleur');

const admin = [authentifier, autoriser('administrateur')];

router.get('/admin/utilisateurs', admin, controleur.lister);
router.post('/admin/utilisateurs', admin, controleur.creer);
router.patch('/admin/utilisateurs/:id', admin, controleur.modifier);

module.exports = router;
