const { z } = require('zod');
const valider = require('../../noyau/valider');
const service = require('./service');

const ID_MAX = 2147483647; // INTEGER de PostgreSQL
const id = z.number().int().positive().max(ID_MAX);
const idTexte = z.coerce.number().int().positive().max(ID_MAX); // paramètres d'URL
const remarques = z.string().trim().min(1).max(1000).optional();

const schemaAssignation = z.object({ idSignalement: id, idEquipe: id, datePrevue: z.iso.date() });
const schemaListe = z.object({
  equipe: idTexte.optional(),
  statut: z.enum(['Pris en charge', 'En cours', 'Resolu', 'Annule']).optional(),
  // Période du planning (F-27)
  du: z.iso.date().optional(),
  au: z.iso.date().optional(),
  page: z.coerce.number().int().min(1).max(10000).default(1),
  limite: z.coerce.number().int().min(1).max(100).default(20),
});
const schemaStatut = z.discriminatedUnion('statut', [
  z.object({ statut: z.literal('En cours'), remarques }),
  // RG-08 : la date de fin est obligatoire
  z.object({ statut: z.literal('Resolu'), dateFin: z.iso.date('La date de fin des travaux est obligatoire'), remarques }),
]);

const schemaReplanification = z.object({ datePrevue: z.iso.date(), remarques: z.string().trim().min(1).max(1000) });

exports.replanifier = async (req, res) => {
  const params = valider(z.object({ id: idTexte }), req.params);
  res.json(await service.replanifier(params.id, valider(schemaReplanification, req.body), req.utilisateur));
};

exports.assigner = async (req, res) => {
  res.status(201).json(await service.assigner(valider(schemaAssignation, req.body), req.utilisateur.id));
};

exports.lister = async (req, res) => {
  res.json(await service.lister(valider(schemaListe, req.query), req.utilisateur.id));
};

exports.ajouterPhoto = async (req, res) => {
  const params = valider(z.object({ id: idTexte }), req.params);
  res.status(201).json(await service.ajouterPhoto(params.id, req.body, req.utilisateur));
};

exports.changerStatut = async (req, res) => {
  const params = valider(z.object({ id: idTexte }), req.params);
  res.json(await service.changerStatut(params.id, valider(schemaStatut, req.body), req.utilisateur));
};
