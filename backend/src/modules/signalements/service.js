const { ErreurApi } = require('../../noyau/erreurs');
const { enTransaction } = require('../../noyau/transaction');
const depot = require('./depot');
const photos = require('../../noyau/photos');

const introuvable = () => new ErreurApi(404, 'SIGNALEMENT_INTROUVABLE', 'Signalement introuvable');
const categorieInconnue = (err) => (err.code === '23503'
  ? new ErreurApi(422, 'CATEGORIE_INCONNUE', 'Ce type de dégradation n\'existe pas') : err);

exports.proches = depot.proches;

exports.creer = async ({ maintenir, ...donnees }, fichiers, idUtilisateur) => {
  if (!fichiers?.length) throw new ErreurApi(422, 'PHOTO_OBLIGATOIRE', 'Joignez au moins une photo'); // RG-01
  for (const { buffer } of fichiers) photos.controler(buffer);
  if (!maintenir) {
    // Figure 4 : le citoyen confirme l'existant, ou renvoie le formulaire avec maintenir=true
    const doublonsPotentiels = await depot.proches(donnees);
    if (doublonsPotentiels.length) return { cree: false, doublonsPotentiels };
  }
  const enregistrees = [];
  try {
    for (const { buffer } of fichiers) enregistrees.push(await photos.enregistrer(buffer));
    return await enTransaction(async (client) => {
      const signalement = await depot.creer(client, { idUtilisateur, ...donnees });
      for (const fichier of enregistrees) await depot.ajouterPhoto(client, signalement.id, fichier);
      await depot.tracer(client, { idSignalement: signalement.id, idUtilisateur, ancien: null, nouveau: 'Nouveau' });
      return { cree: true, ...signalement };
    });
  } catch (err) {
    // Pas de fichier orphelin si l'enregistrement échoue
    await Promise.all(enregistrees.map(photos.supprimer));
    throw categorieInconnue(err);
  }
};

// RG-02 : seul l'auteur, et tant que le signalement est « Nouveau »
async function verrouillerModifiable(client, id, idUtilisateur) {
  const signalement = await depot.verrouiller(client, id);
  if (!signalement) throw introuvable();
  if (signalement.idUtilisateur !== idUtilisateur) throw new ErreurApi(403, 'ACCES_REFUSE', 'Ce signalement n\'est pas le vôtre');
  if (signalement.statut !== 'Nouveau') {
    throw new ErreurApi(409, 'STATUT_INCOMPATIBLE', 'Ce signalement est déjà en cours d\'examen ou terminé');
  }
}

exports.modifier = async (id, donnees, utilisateur) => {
  try {
    await enTransaction(async (client) => {
      await verrouillerModifiable(client, id, utilisateur.id);
      await depot.modifier(client, id, donnees);
    });
  } catch (err) {
    throw categorieInconnue(err);
  }
  return depot.lire(id, utilisateur);
};

exports.annuler = (id, idUtilisateur) => enTransaction(async (client) => {
  await verrouillerModifiable(client, id, idUtilisateur);
  await depot.annuler(client, id, idUtilisateur);
  await depot.tracer(client, { idSignalement: id, idUtilisateur, ancien: 'Nouveau', nouveau: 'Annule' }); // RG-09
  return { id, statut: 'Annule' };
});

exports.lire = async (id, utilisateur) => {
  const signalement = await depot.lire(id, utilisateur);
  if (!signalement) throw introuvable();
  return signalement;
};

exports.photo = async (id, utilisateur) => {
  const photo = await depot.photo(id, utilisateur);
  if (!photo) throw new ErreurApi(404, 'PHOTO_INTROUVABLE', 'Photo introuvable');
  return photos.emplacement(photo.fichier);
};

// Format GeoJSON, directement utilisable par Leaflet (section 5.5)
exports.lister = async (filtres) => {
  const lignes = await depot.lister(filtres);
  return {
    type: 'FeatureCollection', page: filtres.page, limite: filtres.limite, total: lignes[0]?.total ?? 0,
    features: lignes.map(({ total, latitude, longitude, ...properties }) => ({
      type: 'Feature', geometry: { type: 'Point', coordinates: [longitude, latitude] }, properties,
    })),
  };
};

exports.listerDe = async (idUtilisateur, filtres) => {
  const lignes = await depot.listerDe(idUtilisateur, filtres);
  return {
    page: filtres.page, limite: filtres.limite, total: lignes[0]?.total ?? 0,
    signalements: lignes.map(({ total, ...signalement }) => signalement),
  };
};
