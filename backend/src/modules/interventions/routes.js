const express = require('express');
const { authentifier, autoriser } = require('../../noyau/securite');
const { ErreurApi } = require('../../noyau/erreurs');
const controleur = require('./controleur');

const router = express.Router();

const personnel = [authentifier, autoriser('agent', 'administrateur')];

// La photo est le corps de la requête (Content-Type image/jpeg ou image/png)
const lireImage = express.raw({ type: ['image/jpeg', 'image/png'], limit: '2mb' });
const recevoirPhoto = (req, res, next) => lireImage(req, res, (err) => next(
  err?.type === 'entity.too.large' ? new ErreurApi(413, 'PHOTO_TROP_LOURDE', 'Photo trop lourde : 2 Mo au maximum') : err,
));

router.post('/interventions', personnel, controleur.assigner);
router.get('/interventions', personnel, controleur.lister);
router.patch('/interventions/:id', personnel, controleur.replanifier);
router.patch('/interventions/:id/statut', personnel, controleur.changerStatut);
router.post('/interventions/:id/photos', personnel, recevoirPhoto, controleur.ajouterPhoto);

module.exports = router;
