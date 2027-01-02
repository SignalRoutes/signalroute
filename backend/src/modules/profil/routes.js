const router = require('express').Router();
const bcrypt = require('bcrypt');
const { z } = require('zod');
const { rateLimit } = require('express-rate-limit');
const db = require('../../noyau/db');
const { authentifier, autoriser } = require('../../noyau/securite');
const { ErreurApi } = require('../../noyau/erreurs');
const { enTransaction } = require('../../noyau/transaction');
const valider = require('../../noyau/valider');
const { envoyerLien } = require('../auth/verification');

const COLONNES = `id_utilisateur AS id, nom, email, telephone, role, email_verifie AS "emailVerifie", notif_email AS "notifEmail"`;
const lire = async (id) => (await db.query(`SELECT ${COLONNES} FROM utilisateur WHERE id_utilisateur = $1`, [id])).rows[0];

// Middleware placé sur la route (jamais router.use) pour ne pas affecter les autres modules
router.get('/profil', authentifier, async (req, res) => res.json(await lire(req.utilisateur.id)));

const schemaProfil = z.object({
  nom: z.string().trim().min(2).max(100).optional(),
  telephone: z.string().trim().min(1).max(20).nullable().optional(), // null efface le numéro
  notifEmail: z.boolean().optional(),
}).refine((v) => Object.values(v).some((x) => x !== undefined), 'Aucune modification demandée');

router.put('/profil', authentifier, async (req, res) => {
  const { nom, telephone, notifEmail } = valider(schemaProfil, req.body);
  const { rows } = await db.query(
    `UPDATE utilisateur SET nom = COALESCE($2, nom), telephone = CASE WHEN $3 THEN $4 ELSE telephone END,
            notif_email = COALESCE($5, notif_email)
     WHERE id_utilisateur = $1 RETURNING ${COLONNES}`,
    [req.utilisateur.id, nom ?? null, telephone !== undefined, telephone ?? null, notifEmail ?? null],
  );
  res.json(rows[0]);
});

const limiteEnvoi = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 5,
  keyGenerator: (req) => `compte-${req.utilisateur.id}`,
  message: { code: 'TROP_DE_TENTATIVES', message: 'Trop de demandes, réessayez plus tard' },
});
router.post('/profil/verification', authentifier, limiteEnvoi, async (req, res) => {
  const compte = await lire(req.utilisateur.id);
  if (compte.emailVerifie) throw new ErreurApi(409, 'DEJA_VERIFIEE', 'Votre adresse est déjà vérifiée');
  envoyerLien(compte);
  res.status(202).json({ message: 'Un nouveau lien vient d\'être envoyé' });
});

// Section 8.3 : les données personnelles sont effacées, les signalements restent, anonymes.
// Réservé aux citoyens : les comptes du personnel sont gérés par l'administrateur.
const schemaSuppression = z.object({ motDePasse: z.string().min(1) });
router.delete('/profil', authentifier, autoriser('citoyen'), limiteEnvoi, async (req, res) => {
  const { motDePasse } = valider(schemaSuppression, req.body);
  const { id } = req.utilisateur;
  await enTransaction(async (client) => {
    const { rows } = await client.query('SELECT mot_de_passe_hash AS hash FROM utilisateur WHERE id_utilisateur = $1 FOR UPDATE', [id]);
    if (!(await bcrypt.compare(motDePasse, rows[0].hash))) throw new ErreurApi(403, 'MOT_DE_PASSE_INCORRECT', 'Mot de passe incorrect');
    await client.query('DELETE FROM notification WHERE id_utilisateur = $1', [id]);
    await client.query(
      `UPDATE utilisateur SET nom = 'Compte supprimé', email = 'supprime-' || id_utilisateur || '@signalroute.invalid', telephone = NULL,
              mot_de_passe_hash = '!', statut_compte = 'suspendu', email_verifie = FALSE, notif_email = FALSE
       WHERE id_utilisateur = $1`, [id]);
  });
  res.status(204).end();
});

module.exports = router;
