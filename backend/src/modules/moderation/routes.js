const router = require('express').Router();
const { authentifier, autoriser } = require('../../noyau/securite');
const controleur = require('./controleur');

const personnel = [authentifier, autoriser('agent', 'administrateur')];

// Chemin propre au tableau de bord : GET /signalements appartient au module du rôle 4
router.get('/moderation/signalements', personnel, controleur.lister);
router.patch('/signalements/:id/validation', personnel, controleur.examiner);
// RG-04 : retour à un statut antérieur
router.patch('/signalements/:id/statut', authentifier, autoriser('administrateur'), controleur.revenir);
router.patch('/signalements/:id/priorite', personnel, controleur.fixerPriorite);
router.post('/signalements/:id/fusion', personnel, controleur.fusionner);
router.post('/signalements/:id/messages', personnel, controleur.ecrire);

module.exports = router;
