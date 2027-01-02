const { ErreurApi } = require('../../noyau/erreurs');
const { enTransaction } = require('../../noyau/transaction');
const { journaliser } = require('../../noyau/journal');
const depot = require('./depot');

exports.listerCategories = depot.listerCategories;
exports.listerZones = depot.listerZones;
exports.listerEquipes = depot.listerEquipes;

exports.listerJournal = async (filtres) => {
  const lignes = await depot.listerJournal(filtres);
  return {
    page: filtres.page, limite: filtres.limite, total: lignes[0]?.total ?? 0,
    actions: lignes.map(({ total, ...action }) => action),
  };
};

// Exécute une modification et l'inscrit au journal, dans la même transaction
const modifier = (type, verbe, idUtilisateur, operation) => enTransaction(async (client) => {
  const resultat = await operation(client);
  if (!resultat) throw new ErreurApi(404, 'INTROUVABLE', `${type} introuvable`);
  await journaliser(client, { idUtilisateur, action: `${type} : ${verbe}`, objet: `${type} ${resultat.id}`, details: resultat.nom });
  return resultat;
});

const nomUnique = async (promesse) => {
  try {
    return await promesse;
  } catch (err) {
    if (err.code === '23505') throw new ErreurApi(409, 'NOM_UTILISE', 'Ce nom est déjà utilisé');
    throw err;
  }
};
exports.creerCategorie = (valeurs, auteur) => nomUnique(
  modifier('Catégorie', 'création', auteur, (client) => depot.creerCategorie(client, valeurs)));
exports.modifierCategorie = (id, valeurs, auteur) => nomUnique(
  modifier('Catégorie', 'modification', auteur, (client) => depot.modifierCategorie(client, id, valeurs)));

const controlerLimites = async (client, limites) => {
  if (limites && !(await depot.polygoneValide(client, limites))) {
    throw new ErreurApi(422, 'LIMITES_INVALIDES', 'Le contour de la zone se croise lui-même');
  }
};
exports.creerZone = (valeurs, auteur) => modifier('Zone', 'création', auteur, async (client) => {
  await controlerLimites(client, valeurs.limites);
  return depot.creerZone(client, valeurs);
});
exports.modifierZone = (id, valeurs, auteur) => modifier('Zone', 'modification', auteur, async (client) => {
  await controlerLimites(client, valeurs.limites);
  return depot.modifierZone(client, id, valeurs);
});

exports.creerEquipe = ({ nom }, auteur) => modifier('Équipe', 'création', auteur,
  async (client) => depot.lireEquipe(client, await depot.creerEquipe(client, nom)));

exports.modifierEquipe = (id, { nom, membres, idResponsable }, auteur) => modifier('Équipe', 'modification', auteur, async (client) => {
  const actuelle = await depot.verrouillerEquipe(client, id);
  if (!actuelle) return null;
  if (membres && (await depot.fixerMembres(client, id, membres)) !== membres.length) {
    throw new ErreurApi(422, 'MEMBRE_INVALIDE', 'Tous les membres doivent être des agents existants');
  }
  const { membres: presents } = await depot.lireEquipe(client, id);
  const estMembre = (idAgent) => presents.some((m) => m.id === idAgent);
  if (idResponsable && !estMembre(idResponsable)) {
    throw new ErreurApi(422, 'RESPONSABLE_INVALIDE', 'Le responsable doit être membre de l\'équipe');
  }
  // Un responsable retiré de l'équipe cesse de la diriger
  const conserve = estMembre(actuelle.idResponsable) ? actuelle.idResponsable : null;
  await depot.modifierEquipe(client, id, { nom, idResponsable: idResponsable ?? conserve });
  return depot.lireEquipe(client, id);
});
