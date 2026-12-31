const fs = require('fs');
const path = require('path');
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const { gestionErreurs } = require('./noyau/erreurs');

const app = express();
app.use(helmet());
app.use(cors({ origin: process.env.CORS_ORIGINE }));
app.use(express.json({ limit: '100kb' }));

app.get('/api/sante', (req, res) => res.json({ statut: 'ok' }));

// Chargement automatique : tout dossier de src/modules contenant routes.js est monté.
// Ajouter un module ne demande donc aucune modification de ce fichier.
const dossier = path.join(__dirname, 'modules');
for (const nom of fs.readdirSync(dossier).sort()) {
  const fichier = path.join(dossier, nom, 'routes.js');
  if (fs.existsSync(fichier)) app.use('/api', require(fichier));
}

app.use((req, res) => res.status(404).json({ code: 'INTROUVABLE', message: 'Ressource introuvable' }));
app.use(gestionErreurs);

module.exports = app;
