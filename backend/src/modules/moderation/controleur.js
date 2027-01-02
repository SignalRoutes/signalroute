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

const ID_MAX = 2147483647;
const GRAVITES = ['faible', 'moyenne', 'urgente'];
const idTexte = z.coerce.number().int().positive().max(ID_MAX);

const schemaListe = z.object({
  statut: z.enum(['Nouveau', 'Valide', 'Rejete', 'Pris en charge', 'En cours', 'Resolu', 'Annule']).optional(),
  categorie: idTexte.optional(),
  gravite: z.enum(GRAVITES).optional(),
  zone: idTexte.optional(),
  du: z.iso.date().optional(),
  au: z.iso.date().optional(),
  tri: z.enum(['priorite', 'date']).default('priorite'),
  page: z.coerce.number().int().min(1).max(10000).default(1),
  limite: z.coerce.number().int().min(1).max(100).default(20),
});
const schemaPriorite = z.object({
  gravite: z.enum(GRAVITES).optional(),
  // 1 : voie peu fréquentée, 2 : moyennement, 3 : très fréquentée
  frequentation: z.number().int().min(1).max(3).optional(),
}).refine((v) => v.gravite || v.frequentation, 'Indiquez la gravité ou la fréquentation');
const schemaFusion = z.object({
  doublons: z.array(z.number().int().positive().max(ID_MAX)).min(1).max(20)
    .refine((ids) => new Set(ids).size === ids.length, 'Un doublon est cité deux fois'),
});
// 240 : avec sa phrase d'introduction, le texte doit tenir dans notification.message (300)
const schemaMessage = z.object({ message: z.string().trim().min(1).max(240) });

const schemaRetour = z.object({
  statut: z.enum(['Nouveau', 'Valide', 'Pris en charge', 'En cours']),
  motif: z.string('Le motif est obligatoire').trim().min(1, 'Le motif est obligatoire').max(200),
});

exports.lister = async (req, res) => {
  res.json(await service.lister(valider(schemaListe, req.query)));
};

exports.revenir = async (req, res) => {
  const { id } = valider(schemaId, req.params);
  res.json(await service.revenir(id, valider(schemaRetour, req.body), req.utilisateur.id));
};

exports.fixerPriorite = async (req, res) => {
  const { id } = valider(schemaId, req.params);
  res.json(await service.fixerPriorite(id, valider(schemaPriorite, req.body), req.utilisateur.id));
};

exports.fusionner = async (req, res) => {
  const { id } = valider(schemaId, req.params);
  const { doublons } = valider(
    schemaFusion.refine((v) => !v.doublons.includes(id), 'Un signalement ne peut pas être son propre doublon'), req.body,
  );
  res.json(await service.fusionner(id, doublons, req.utilisateur.id));
};

exports.ecrire = async (req, res) => {
  const { id } = valider(schemaId, req.params);
  res.status(201).json(await service.ecrire(id, valider(schemaMessage, req.body).message, req.utilisateur.id));
};

exports.examiner = async (req, res) => {
  const { id } = valider(schemaId, req.params);
  res.json(await service.examiner(id, valider(schemaValidation, req.body), req.utilisateur.id));
};
