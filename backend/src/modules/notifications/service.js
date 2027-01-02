const { ErreurApi } = require('../../noyau/erreurs');
const depot = require('./depot');

exports.lister = async (idUtilisateur, filtres) => {
  const [notifications, nonLues] = await Promise.all([
    depot.lister(idUtilisateur, filtres),
    depot.compterNonLues(idUtilisateur),
  ]);
  return { nonLues, page: filtres.page, limite: filtres.limite, notifications };
};

exports.marquerLue = async (id, idUtilisateur) => {
  const notification = await depot.marquerLue(id, idUtilisateur);
  if (!notification) throw new ErreurApi(404, 'NOTIFICATION_INTROUVABLE', 'Notification introuvable');
  return notification;
};
