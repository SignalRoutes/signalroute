const router = require('express').Router();
const { authentifier, autoriser } = require('../../noyau/securite');
const controleur = require('./controleur');

const admin = [authentifier, autoriser('administrateur')];
const personnel = [authentifier, autoriser('agent', 'administrateur')];

// Lecture publique : nécessaire au formulaire de signalement et aux filtres de la carte
router.get('/categories', controleur.listerCategories);
router.get('/zones', controleur.listerZones);
// Les agents choisissent une équipe au moment d'assigner (F-21)
router.get('/equipes', personnel, controleur.listerEquipes);

router.get('/admin/categories', admin, controleur.listerCategories);
router.post('/admin/categories', admin, controleur.creerCategorie);
router.patch('/admin/categories/:id', admin, controleur.modifierCategorie);
router.get('/admin/zones', admin, controleur.listerZones);
router.post('/admin/zones', admin, controleur.creerZone);
router.patch('/admin/zones/:id', admin, controleur.modifierZone);
router.post('/admin/equipes', admin, controleur.creerEquipe);
router.patch('/admin/equipes/:id', admin, controleur.modifierEquipe);
router.get('/admin/journal', admin, controleur.listerJournal);

module.exports = router;
