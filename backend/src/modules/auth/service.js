const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const { ErreurApi } = require('../../noyau/erreurs');
const depot = require('./depot');

exports.inscrire = async ({ nom, email, telephone, motDePasse }) => {
  const hash = await bcrypt.hash(motDePasse, 12);
  try {
    // Le rôle n'est jamais lu depuis la requête : toute inscription crée un citoyen
    return await depot.creer({ nom, email, telephone, hash });
  } catch (err) {
    if (err.code === '23505') throw new ErreurApi(409, 'EMAIL_UTILISE', 'Cette adresse est déjà utilisée');
    throw err;
  }
};

exports.connecter = async ({ email, motDePasse }) => {
  const compte = await depot.trouverParEmail(email);
  const correct = compte && (await bcrypt.compare(motDePasse, compte.mot_de_passe_hash));
  if (!correct) throw new ErreurApi(401, 'IDENTIFIANTS_INVALIDES', 'Email ou mot de passe incorrect');
  if (compte.statut_compte !== 'actif') throw new ErreurApi(403, 'COMPTE_SUSPENDU', 'Ce compte est suspendu');

  const jeton = jwt.sign({}, process.env.JWT_SECRET, {
    subject: String(compte.id_utilisateur),
    expiresIn: process.env.JWT_DUREE || '2h',
    algorithm: 'HS256',
  });
  return { jeton, role: compte.role };
};
