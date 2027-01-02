// Vérification de l'adresse (F-01) : un lien signé, valable 24 heures, envoyé par courriel.
const jwt = require('jsonwebtoken');
const db = require('../../noyau/db');
const courriel = require('../../noyau/courriel');
const { ErreurApi } = require('../../noyau/erreurs');

// Clé distincte de celle des sessions : ce lien ne permet pas de se connecter
const cle = () => `${process.env.JWT_SECRET}:verification`;

exports.envoyerLien = ({ id, email }) => {
  const jeton = jwt.sign({ email }, cle(), { subject: String(id), expiresIn: '24h', algorithm: 'HS256' });
  const lien = `${process.env.URL_APPLICATION || 'http://localhost:5173'}/verification?jeton=${jeton}`;
  // Pas d'attente : une panne de messagerie ne doit pas bloquer l'inscription
  courriel.envoyer({
    destinataire: email,
    sujet: 'Vérifiez votre adresse',
    texte: `Bienvenue sur SignalRoute. Pour confirmer votre adresse, ouvrez ce lien (valable 24 heures) :\n${lien}\n\nSi vous n'avez pas créé de compte, ignorez ce message.`,
  }).catch((err) => console.error('Envoi du courriel impossible :', err.message));
};

exports.verifier = async (jeton) => {
  const invalide = () => new ErreurApi(422, 'LIEN_INVALIDE', 'Lien invalide ou expiré');
  let contenu;
  try {
    contenu = jwt.verify(jeton, cle(), { algorithms: ['HS256'] });
  } catch {
    throw invalide();
  }
  const { rowCount } = await db.query(
    'UPDATE utilisateur SET email_verifie = TRUE WHERE id_utilisateur = $1 AND email = $2', [contenu.sub, contenu.email]);
  if (!rowCount) throw invalide();
};
