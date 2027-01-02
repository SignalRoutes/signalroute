const { z } = require('zod');
const valider = require('../../noyau/valider');
const service = require('./service');

const schemaId = z.object({ id: z.coerce.number().int().positive().max(2147483647) });
const schemaCommentaire = z.object({
  texte: z.string().trim().min(1).max(500),
  visibilite: z.enum(['public', 'interne']).default('public'),
});
const schemaListe = z.object({
  page: z.coerce.number().int().min(1).max(10000).default(1),
  limite: z.coerce.number().int().min(1).max(100).default(50),
});

exports.confirmer = async (req, res) => {
  res.status(201).json(await service.confirmer(valider(schemaId, req.params).id, req.utilisateur));
};
exports.commenter = async (req, res) => {
  const { id } = valider(schemaId, req.params);
  res.status(201).json(await service.commenter(id, valider(schemaCommentaire, req.body), req.utilisateur));
};
exports.listerCommentaires = async (req, res) => {
  const { id } = valider(schemaId, req.params);
  res.json(await service.listerCommentaires(id, valider(schemaListe, req.query), req.utilisateur));
};
