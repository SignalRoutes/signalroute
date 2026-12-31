const { z } = require('zod');
const valider = require('../../noyau/valider');
const service = require('./service');

const email = z.string().trim().toLowerCase().pipe(z.email().max(150));
// bcrypt ignore tout ce qui dépasse 72 octets
const motDePasse = z.string().min(8).refine((m) => Buffer.byteLength(m) <= 72, 'Mot de passe trop long');

const schemaInscription = z.object({
  nom: z.string().trim().min(2).max(100),
  email,
  telephone: z.string().trim().max(20).optional(),
  motDePasse,
});
const schemaConnexion = z.object({ email, motDePasse: z.string().min(1) });

exports.inscription = async (req, res) => {
  res.status(201).json(await service.inscrire(valider(schemaInscription, req.body)));
};

exports.connexion = async (req, res) => {
  res.json(await service.connecter(valider(schemaConnexion, req.body)));
};
