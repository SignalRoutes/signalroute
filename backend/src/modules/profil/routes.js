const router = require('express').Router();
const db = require('../../noyau/db');
const { authentifier } = require('../../noyau/securite');

// Middleware placé sur la route (jamais router.use) pour ne pas affecter les autres modules
router.get('/profil', authentifier, async (req, res) => {
  const { rows } = await db.query(
    'SELECT id_utilisateur AS id, nom, email, telephone, role FROM utilisateur WHERE id_utilisateur = $1',
    [req.utilisateur.id],
  );
  res.json(rows[0]);
});

module.exports = router;
