const { z } = require('zod');
const valider = require('../../noyau/valider');
const service = require('./service');

const schemaId = z.object({ id: z.coerce.number().int().positive().max(2147483647) });
const schemaListe = z.object({
  // Par défaut, seules les non lues sont renvoyées ; toutes=true donne l'historique (écran E06)
  toutes: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  page: z.coerce.number().int().min(1).max(10000).default(1),
  limite: z.coerce.number().int().min(1).max(100).default(20),
});

exports.lister = async (req, res) => {
  res.json(await service.lister(req.utilisateur.id, valider(schemaListe, req.query)));
};

exports.marquerLue = async (req, res) => {
  res.json(await service.marquerLue(valider(schemaId, req.params).id, req.utilisateur.id));
};
