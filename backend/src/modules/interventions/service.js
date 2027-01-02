const { ErreurApi } = require('../../noyau/erreurs');
const { journaliser } = require('../../noyau/journal');
const { enTransaction } = require('../../noyau/transaction');
const photos = require('../../noyau/photos');
// Modules du même rôle (5) : import permis par les règles du README
const { expedier } = require('../notifications/envoi');
const { changerStatut } = require('../moderation/statuts');
const depot = require('./depot');

const MAX_PHOTOS = 3;

// UC-04 : seule l'équipe assignée agit ; l'administrateur supervise
async function verrouillerAutorisee(client, id, utilisateur, equipe) {
  const intervention = await depot.verrouiller(client, id);
  if (!intervention) throw new ErreurApi(404, 'INTERVENTION_INTROUVABLE', 'Intervention introuvable');
  if (utilisateur.role !== 'administrateur' && intervention.id_equipe !== equipe) {
    throw new ErreurApi(403, 'ACCES_REFUSE', 'Cette intervention est assignée à une autre équipe');
  }
  // Annulée par un retour en arrière (RG-04) : elle ne doit plus agir sur le signalement
  if (intervention.statut === 'Annule') throw new ErreurApi(409, 'STATUT_INCOMPATIBLE', 'Cette intervention a été annulée');
  return intervention;
}

exports.assigner = async ({ idSignalement, idEquipe, datePrevue }, idAuteur) => {
  if (await depot.estPassee(datePrevue)) {
    throw new ErreurApi(422, 'DATE_INVALIDE', 'La date prévue est déjà passée');
  }
  try {
    const intervention = await enTransaction(async (client) => {
      // Refuse tout signalement qui n'est pas « Valide » (RG-07)
      await changerStatut(client, { idSignalement, nouveauStatut: 'Pris en charge', idAuteur });
      return depot.lire(client, await depot.creer(client, { idSignalement, idEquipe, datePrevue }));
    });
    expedier(idSignalement);
    return intervention;
  } catch (err) {
    if (err.code === '23503') throw new ErreurApi(404, 'EQUIPE_INTROUVABLE', 'Équipe introuvable');
    throw err;
  }
};

// Un membre d'une équipe voit ses missions (F-24) ; sans équipe (bureau, administrateur), on voit tout.
exports.lister = async ({ equipe, ...filtres }, idUtilisateur) => {
  const idEquipe = equipe ?? (await depot.equipeDe(idUtilisateur));
  const lignes = await depot.lister({ idEquipe, ...filtres });
  return {
    page: filtres.page,
    limite: filtres.limite,
    total: lignes[0]?.total ?? 0,
    interventions: lignes.map(({ total, ...intervention }) => intervention),
  };
};

exports.changerStatut = async (id, { statut, dateFin, remarques }, utilisateur) => {
  const equipe = await depot.equipeDe(utilisateur.id);
  const resultat = await enTransaction(async (client) => {
    const intervention = await verrouillerAutorisee(client, id, utilisateur, equipe);
    await changerStatut(client, {
      idSignalement: intervention.id_signalement, nouveauStatut: statut, idAuteur: utilisateur.id,
    });
    if (statut === 'En cours') {
      await depot.demarrer(client, id, remarques);
    } else {
      // Décision du groupe, plus stricte que RG-08 : pas de clôture sans photo après travaux
      if (!(await depot.compterPhotosApres(client, id))) {
        throw new ErreurApi(422, 'PHOTO_OBLIGATOIRE', 'Ajoutez une photo après travaux avant de clôturer');
      }
      const { rowCount } = await depot.terminer(client, id, dateFin, remarques);
      if (!rowCount) {
        throw new ErreurApi(422, 'DATE_INVALIDE', 'La date de fin doit être comprise entre le début des travaux et aujourd\'hui');
      }
    }
    return depot.lire(client, id);
  });
  expedier(resultat.idSignalement);
  return resultat;
};

// UC-04, A3 : travaux impossibles, une remarque est saisie et la date change
exports.replanifier = async (id, { datePrevue, remarques }, utilisateur) => {
  if (await depot.estPassee(datePrevue)) throw new ErreurApi(422, 'DATE_INVALIDE', 'La date prévue est déjà passée');
  const equipe = await depot.equipeDe(utilisateur.id);
  return enTransaction(async (client) => {
    const intervention = await verrouillerAutorisee(client, id, utilisateur, equipe);
    if (intervention.statut === 'Resolu') throw new ErreurApi(409, 'STATUT_INCOMPATIBLE', 'Cette intervention est terminée');
    await depot.replanifier(client, id, datePrevue, remarques);
    await journaliser(client, {
      idUtilisateur: utilisateur.id, action: 'Replanification', objet: `Intervention ${id}`, details: `${datePrevue} : ${remarques}`,
    });
    return depot.lire(client, id);
  });
};

exports.ajouterPhoto = async (id, contenu, utilisateur) => {
  photos.controler(contenu);
  const equipe = await depot.equipeDe(utilisateur.id);
  let fichier;
  try {
    return await enTransaction(async (client) => {
      const intervention = await verrouillerAutorisee(client, id, utilisateur, equipe);
      if (intervention.statut !== 'En cours') {
        throw new ErreurApi(409, 'STATUT_INCOMPATIBLE', 'La photo s\'ajoute pendant les travaux (statut « En cours »)');
      }
      if ((await depot.compterPhotosApres(client, id)) >= MAX_PHOTOS) {
        throw new ErreurApi(409, 'TROP_DE_PHOTOS', `${MAX_PHOTOS} photos après travaux au maximum`);
      }
      fichier = await photos.enregistrer(contenu);
      return depot.ajouterPhotoApres(client, intervention.id_signalement, fichier);
    });
  } catch (err) {
    // Pas de fichier orphelin si la base a refusé l'enregistrement
    if (fichier) await photos.supprimer(fichier);
    throw err;
  }
};
