// API ouverte en lecture seule (F-44), inspirée d'Open311 GeoReport v2, pour d'autres services (urbanisme, transport).
// Seuls les signalements vérifiés par un agent sont publiés, sans aucune donnée personnelle.
const router = require('express').Router();
const { z } = require('zod');
const { rateLimit } = require('express-rate-limit');
const db = require('../../noyau/db');
const valider = require('../../noyau/valider');
const { ErreurApi } = require('../../noyau/erreurs');

const limite = rateLimit({
  windowMs: 60 * 1000,
  limit: 60,
  message: { code: 'TROP_DE_DEMANDES', message: '60 demandes par minute au maximum' },
});
// Données publiques : lisibles depuis n'importe quel site, contrairement au reste de l'API
const ouvrir = (req, res, next) => { res.set('Access-Control-Allow-Origin', '*'); next(); };

const id = z.coerce.number().int().positive().max(2147483647);
const date = z.union([z.iso.date(), z.iso.datetime({ offset: true })]);
const schemaListe = z.object({
  status: z.enum(['open', 'closed']).optional(),
  service_code: id.optional(),
  start_date: date.optional(),
  end_date: date.optional(),
  page: z.coerce.number().int().min(1).max(10000).default(1),
  page_size: z.coerce.number().int().min(1).max(200).default(50),
});

const DEMANDE = `
  SELECT s.id_signalement AS service_request_id, CASE WHEN s.statut = 'Resolu' THEN 'closed' ELSE 'open' END AS status,
         s.statut AS status_notes, s.id_categorie AS service_code, c.nom AS service_name, s.description, s.gravite AS severity,
         s.date_creation AS requested_datetime,
         (SELECT max(h.date_changement) FROM historique_statut h WHERE h.id_signalement = s.id_signalement) AS updated_datetime,
         s.adresse AS address, ST_Y(s.position::geometry) AS lat, ST_X(s.position::geometry) AS long
  FROM signalement s JOIN categorie c USING (id_categorie)
  WHERE s.statut IN ('Valide', 'Pris en charge', 'En cours', 'Resolu')`;

router.get('/ouverte/v2/services', ouvrir, limite, async (req, res) => {
  const { rows } = await db.query(
    `SELECT id_categorie AS service_code, nom AS service_name, description FROM categorie ORDER BY id_categorie`);
  res.json(rows);
});

router.get('/ouverte/v2/requests', ouvrir, limite, async (req, res) => {
  const f = valider(schemaListe, req.query);
  const { rows } = await db.query(
    `${DEMANDE} AND ($1::text IS NULL OR (s.statut = 'Resolu') = ($1 = 'closed')) AND ($2::int IS NULL OR s.id_categorie = $2)
       AND ($3::timestamptz IS NULL OR s.date_creation >= $3::timestamptz) AND ($4::timestamptz IS NULL OR s.date_creation <= $4::timestamptz)
     ORDER BY s.date_creation DESC, s.id_signalement DESC LIMIT $5 OFFSET $6`,
    [f.status ?? null, f.service_code ?? null, f.start_date ?? null, f.end_date ?? null, f.page_size, (f.page - 1) * f.page_size]);
  res.json(rows);
});

router.get('/ouverte/v2/requests/:id', ouvrir, limite, async (req, res) => {
  const { rows } = await db.query(`${DEMANDE} AND s.id_signalement = $1`, [valider(z.object({ id }), req.params).id]);
  if (!rows[0]) throw new ErreurApi(404, 'DEMANDE_INTROUVABLE', 'Demande introuvable');
  res.json(rows);
});

module.exports = router;
