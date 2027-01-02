const { z } = require('zod');
const valider = require('../../noyau/valider');
const service = require('./service');

const idTexte = z.coerce.number().int().positive().max(2147483647);
const nom = z.string().trim().min(2).max(100);
const telephone = z.string().trim().min(1).max(20);
const role = z.enum(['citoyen', 'agent', 'administrateur']);
const statut = z.enum(['actif', 'suspendu']);
const idEquipe = z.number().int().positive().max(2147483647);

const schemaListe = z.object({
  role: role.optional(),
  statut: statut.optional(),
  recherche: z.string().trim().min(1).max(100).optional(),
  page: z.coerce.number().int().min(1).max(10000).default(1),
  limite: z.coerce.number().int().min(1).max(100).default(20),
});
const schemaCreation = z.object({
  nom,
  email: z.string().trim().toLowerCase().pipe(z.email().max(150)),
  telephone: telephone.optional(),
  motDePasse: z.string().min(8).refine((m) => Buffer.byteLength(m) <= 72, 'Mot de passe trop long'),
  role,
  idEquipe: idEquipe.optional(),
});
const schemaModification = z.object({
  nom, telephone: telephone.nullable(), role, statut, idEquipe: idEquipe.nullable(),
}).partial().refine((v) => Object.values(v).some((x) => x !== undefined), 'Aucune modification demandée');

exports.lister = async (req, res) => res.json(await service.lister(valider(schemaListe, req.query)));
exports.creer = async (req, res) => {
  res.status(201).json(await service.creer(valider(schemaCreation, req.body), req.utilisateur.id));
};
exports.modifier = async (req, res) => {
  const { id } = valider(z.object({ id: idTexte }), req.params);
  res.json(await service.modifier(id, valider(schemaModification, req.body), req.utilisateur.id));
};
