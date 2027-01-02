const { z } = require('zod');
const valider = require('../../noyau/valider');
const service = require('./service');

const ID_MAX = 2147483647;
const id = z.number().int().positive().max(ID_MAX);
const idTexte = z.coerce.number().int().positive().max(ID_MAX);
const nonVide = (v) => Object.values(v).some((x) => x !== undefined);
const modifiable = (schema) => schema.partial().refine(nonVide, 'Aucune modification demandée');

const categorie = z.object({ nom: z.string().trim().min(2).max(60), description: z.string().trim().max(1000).optional() });

// GeoJSON Polygon : anneaux fermés de points [longitude, latitude]
const point = z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]);
const anneau = z.array(point).min(4).max(1000).refine(
  (p) => p[0][0] === p.at(-1)[0] && p[0][1] === p.at(-1)[1], 'Le contour doit se refermer sur son premier point',
);
const zone = z.object({
  nom: z.string().trim().min(2).max(100),
  limites: z.object({ type: z.literal('Polygon'), coordinates: z.array(anneau).min(1).max(10) }),
});

const equipe = z.object({ nom: z.string().trim().min(2).max(100) });
const equipeModifiee = z.object({
  nom: equipe.shape.nom,
  membres: z.array(id).max(200).refine((ids) => new Set(ids).size === ids.length, 'Un membre est cité deux fois'),
  idResponsable: id,
});

const journal = z.object({
  utilisateur: idTexte.optional(),
  du: z.iso.date().optional(),
  au: z.iso.date().optional(),
  page: z.coerce.number().int().min(1).max(10000).default(1),
  limite: z.coerce.number().int().min(1).max(100).default(20),
});

const lister = (action) => async (req, res) => res.json(await action());
const creer = (schema, action) => async (req, res) => {
  res.status(201).json(await action(valider(schema, req.body), req.utilisateur.id));
};
const modifier = (schema, action) => async (req, res) => {
  const params = valider(z.object({ id: idTexte }), req.params);
  res.json(await action(params.id, valider(schema, req.body), req.utilisateur.id));
};

exports.listerCategories = lister(service.listerCategories);
exports.creerCategorie = creer(categorie, service.creerCategorie);
exports.modifierCategorie = modifier(modifiable(categorie), service.modifierCategorie);
exports.listerZones = lister(service.listerZones);
exports.creerZone = creer(zone, service.creerZone);
exports.modifierZone = modifier(modifiable(zone), service.modifierZone);
exports.listerEquipes = lister(service.listerEquipes);
exports.creerEquipe = creer(equipe, service.creerEquipe);
exports.modifierEquipe = modifier(modifiable(equipeModifiee), service.modifierEquipe);
exports.listerJournal = async (req, res) => res.json(await service.listerJournal(valider(journal, req.query)));
