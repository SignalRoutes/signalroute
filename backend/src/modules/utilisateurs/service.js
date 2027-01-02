const bcrypt = require('bcrypt');
const { ErreurApi } = require('../../noyau/erreurs');
const { enTransaction } = require('../../noyau/transaction');
const { journaliser } = require('../../noyau/journal');
const depot = require('./depot');

const traduire = (err) => {
  if (err.code === '23505') return new ErreurApi(409, 'EMAIL_UTILISE', 'Cette adresse est déjà utilisée');
  if (err.code === '23503') return new ErreurApi(422, 'EQUIPE_INCONNUE', 'Cette équipe n\'existe pas');
  return err;
};
const controlerEquipe = ({ role, idEquipe }) => {
  if (idEquipe && role !== 'agent') throw new ErreurApi(422, 'EQUIPE_INTERDITE', 'Seul un agent peut appartenir à une équipe');
};

exports.lister = async (filtres) => {
  const lignes = await depot.lister(filtres);
  return {
    page: filtres.page, limite: filtres.limite, total: lignes[0]?.total ?? 0,
    utilisateurs: lignes.map(({ total, ...utilisateur }) => utilisateur),
  };
};

exports.creer = async ({ motDePasse, ...donnees }, idAuteur) => {
  controlerEquipe(donnees);
  const hash = await bcrypt.hash(motDePasse, 12);
  try {
    return await enTransaction(async (client) => {
      const compte = await depot.creer(client, { ...donnees, hash });
      await journaliser(client, { idUtilisateur: idAuteur, action: 'Compte : création', objet: `Utilisateur ${compte.id}`, details: `rôle ${compte.role}` });
      return compte;
    });
  } catch (err) {
    throw traduire(err);
  }
};

exports.modifier = async (id, modifications, idAuteur) => {
  // Évite qu'un administrateur se bloque lui-même hors de l'administration
  if (id === idAuteur && (modifications.role || modifications.statut)) {
    throw new ErreurApi(409, 'PROPRE_COMPTE', 'Vous ne pouvez pas changer votre propre rôle ni votre statut');
  }
  try {
    return await enTransaction(async (client) => {
      const actuel = await depot.verrouiller(client, id);
      if (!actuel) throw new ErreurApi(404, 'UTILISATEUR_INTROUVABLE', 'Utilisateur introuvable');
      const voulu = { ...actuel, ...modifications };
      if (voulu.role !== 'agent' && modifications.idEquipe === undefined) voulu.idEquipe = null;
      controlerEquipe(voulu);
      const compte = await depot.enregistrer(client, voulu);
      const details = ['nom', 'telephone', 'role', 'statut', 'idEquipe'].filter((c) => compte[c] !== actuel[c])
        // Pas de donnée personnelle dans le journal : seulement le nom du champ
        .map((c) => (['nom', 'telephone'].includes(c) ? c : `${c} : ${actuel[c]} > ${compte[c]}`)).join(', ');
      await journaliser(client, { idUtilisateur: idAuteur, action: 'Compte : modification', objet: `Utilisateur ${id}`, details });
      return compte;
    });
  } catch (err) {
    throw traduire(err);
  }
};
