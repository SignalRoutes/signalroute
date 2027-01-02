const { z } = require('zod');
const valider = require('../../noyau/valider');
const service = require('./service');

// Limite du type INTEGER de PostgreSQL
const schemaId = z.object({ id: z.coerce.number().int().positive().max(2147483647) });

const schemaValidation = z.discriminatedUnion('decision', [
  z.object({
    decision: z.literal('valider'),
    gravite: z.enum(['faible', 'moyenne', 'urgente']).optional(),
  }),
  z.object({
    decision: z.literal('rejeter'),
    // 200 et non 300 : le motif doit tenir, avec sa phrase, dans notification.message (300)
    motif: z.string('Le motif du rejet est obligatoire').trim()
      .min(1, 'Le motif du rejet est obligatoire').max(200),
  }),
]);

exports.examiner = async (req, res) => {
  const { id } = valider(schemaId, req.params);
  res.json(await service.examiner(id, valider(schemaValidation, req.body), req.utilisateur.id));
};
