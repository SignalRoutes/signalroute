const { randomUUID } = require('crypto');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const { ErreurApi } = require('../../noyau/erreurs');
const courriel = require('../../noyau/courriel');
const { envoyerLien } = require('./verification');
const depot = require('./depot');

// Comparé quand le compte n'existe pas : la réponse prend le même temps dans les deux cas
const hashFactice = bcrypt.hash(randomUUID(), 12);

exports.inscrire = async ({ nom, email, telephone, motDePasse }) => {
  const hash = await bcrypt.hash(motDePasse, 12);
  try {
    // Le rôle n'est jamais lu depuis la requête : toute inscription crée un citoyen
    const compte = await depot.creer({ nom, email, telephone, hash });
    envoyerLien(compte);
    return compte;
  } catch (err) {
    if (err.code === '23505') throw new ErreurApi(409, 'EMAIL_UTILISE', 'Cette adresse est déjà utilisée');
    throw err;
  }
};

exports.connecter = async ({ email, motDePasse }) => {
  const compte = await depot.trouverParEmail(email);
  const correct = await bcrypt.compare(motDePasse, compte?.mot_de_passe_hash ?? (await hashFactice));
  if (!compte || !correct) throw new ErreurApi(401, 'IDENTIFIANTS_INVALIDES', 'Email ou mot de passe incorrect');
  if (compte.statut_compte !== 'actif') throw new ErreurApi(403, 'COMPTE_SUSPENDU', 'Ce compte est suspendu');

  const jeton = jwt.sign({}, process.env.JWT_SECRET, {
    subject: String(compte.id_utilisateur),
    expiresIn: process.env.JWT_DUREE || '2h',
    algorithm: 'HS256',
  });
  return { jeton, role: compte.role };
};

// Le hash actuel entre dans la clé : le lien ne sert qu'une fois, puisque le hash change ensuite
const cleReinitialisation = (compte) => `${process.env.JWT_SECRET}:${compte.mot_de_passe_hash}`;

exports.demanderReinitialisation = async (email) => {
  const compte = await depot.trouverParEmail(email);
  // « ! » : compte invité, sans mot de passe
  if (!compte || compte.statut_compte !== 'actif' || compte.mot_de_passe_hash === '!') return;
  const jeton = jwt.sign({}, cleReinitialisation(compte), {
    subject: String(compte.id_utilisateur), expiresIn: '30m', algorithm: 'HS256',
  });
  const lien = `${process.env.URL_APPLICATION || 'http://localhost:5173'}/mot-de-passe?jeton=${jeton}`;
  // Pas d'attente : la durée de l'envoi révélerait que le compte existe
  courriel.envoyer({
    destinataire: email,
    sujet: 'Réinitialisation de votre mot de passe',
    texte: `Pour choisir un nouveau mot de passe, ouvrez ce lien (valable 30 minutes) :\n${lien}\n\nSi vous n'avez rien demandé, ignorez ce message.`,
  }).catch((err) => console.error('Envoi du courriel impossible :', err.message));
};

exports.reinitialiser = async ({ jeton, motDePasse }) => {
  const invalide = () => new ErreurApi(422, 'LIEN_INVALIDE', 'Lien invalide, expiré ou déjà utilisé');
  const id = Number(jwt.decode(jeton)?.sub);
  if (!Number.isInteger(id) || id < 1 || id > 2147483647) throw invalide();
  const compte = await depot.trouverParId(id);
  if (!compte || compte.statut_compte !== 'actif') throw invalide();
  try {
    jwt.verify(jeton, cleReinitialisation(compte), { algorithms: ['HS256'] });
  } catch {
    throw invalide();
  }
  const hash = await bcrypt.hash(motDePasse, 12);
  if (!(await depot.changerMotDePasse(id, compte.mot_de_passe_hash, hash))) throw invalide();
};
