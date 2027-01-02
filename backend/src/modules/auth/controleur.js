const { z } = require('zod');
const valider = require('../../noyau/valider');
const service = require('./service');
const { verifier } = require('./verification');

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

// Deux usages : { email } demande un lien, { jeton, motDePasse } choisit le nouveau mot de passe
const schemaMotDePasse = z.union([
  z.strictObject({ email }),
  z.strictObject({ jeton: z.string().min(1).max(2000), motDePasse }),
]);

exports.inscription = async (req, res) => {
  res.status(201).json(await service.inscrire(valider(schemaInscription, req.body)));
};

exports.connexion = async (req, res) => {
  res.json(await service.connecter(valider(schemaConnexion, req.body)));
};

exports.verification = async (req, res) => {
  await verifier(valider(z.object({ jeton: z.string().min(1).max(2000) }), req.body).jeton);
  res.json({ message: 'Adresse vérifiée' });
};

exports.motDePasse = async (req, res) => {
  const donnees = valider(schemaMotDePasse, req.body);
  if (donnees.email) {
    await service.demanderReinitialisation(donnees.email);
    // Même réponse que le compte existe ou non, pour ne pas révéler les adresses inscrites
    return res.status(202).json({ message: 'Si un compte existe pour cette adresse, un lien vient d\'être envoyé' });
  }
  await service.reinitialiser(donnees);
  return res.json({ message: 'Mot de passe modifié' });
};
