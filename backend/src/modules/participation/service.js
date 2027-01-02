const { ErreurApi } = require('../../noyau/erreurs');
const { enTransaction } = require('../../noyau/transaction');
// Module du même rôle (4) : import permis par les règles du README
const { estVisible } = require('../signalements/depot');
const { estPersonnel } = require('../signalements/acces');
const depot = require('./depot');

const introuvable = () => new ErreurApi(404, 'SIGNALEMENT_INTROUVABLE', 'Signalement introuvable');

exports.confirmer = (id, utilisateur) => enTransaction(async (client) => {
  const signalement = await depot.verrouiller(client, id);
  if (!signalement) throw introuvable();
  if (['Resolu', 'Rejete', 'Annule'].includes(signalement.statut)) {
    throw new ErreurApi(409, 'STATUT_INCOMPATIBLE', 'Ce signalement est terminé');
  }
  if (signalement.idUtilisateur === utilisateur.id) {
    throw new ErreurApi(409, 'PROPRE_SIGNALEMENT', 'Vous êtes l\'auteur de ce signalement');
  }
  if (!(await depot.confirmer(client, id, utilisateur.id))) {
    throw new ErreurApi(409, 'DEJA_CONFIRME', 'Vous avez déjà confirmé ce signalement');
  }
  return depot.incrementer(client, id);
});

exports.commenter = async (id, { texte, visibilite }, utilisateur) => {
  if (visibilite === 'interne' && !estPersonnel(utilisateur)) {
    throw new ErreurApi(403, 'ACCES_REFUSE', 'Les commentaires internes sont réservés au personnel');
  }
  if (!(await estVisible(id, utilisateur))) throw introuvable();
  return depot.commenter({ idSignalement: id, idUtilisateur: utilisateur.id, texte, visibilite });
};

exports.listerCommentaires = async (id, filtres, utilisateur) => {
  if (!(await estVisible(id, utilisateur))) throw introuvable();
  const lignes = await depot.listerCommentaires(id, { ...filtres, personnel: estPersonnel(utilisateur), idLecteur: utilisateur?.id });
  return {
    page: filtres.page, limite: filtres.limite, total: lignes[0]?.total ?? 0,
    commentaires: lignes.map(({ total, ...commentaire }) => commentaire),
  };
};
