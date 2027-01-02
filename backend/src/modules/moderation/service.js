const { ErreurApi } = require('../../noyau/erreurs');
const { journaliser } = require('../../noyau/journal');
const { enTransaction } = require('../../noyau/transaction');
const { notifier, expedier } = require('../notifications/envoi');
const interventions = require('../interventions/depot');
const { changerStatut } = require('./statuts');
const depot = require('./depot');

exports.examiner = async (idSignalement, { decision, motif, gravite }, idAuteur) => {
  const resultat = await enTransaction(async (client) => {
    const nouveauStatut = decision === 'valider' ? 'Valide' : 'Rejete';
    await changerStatut(client, { idSignalement, nouveauStatut, idAuteur, motif });
    if (gravite) await depot.fixerGravite(client, idSignalement, gravite);
    return depot.resume(client, idSignalement);
  });
  expedier(idSignalement);
  return resultat;
};

// RG-04 : seul l'administrateur revient à un statut antérieur ; l'intervention suit le signalement
exports.revenir = async (idSignalement, { statut, motif }, idAuteur) => {
  const resultat = await enTransaction(async (client) => {
    // Même ordre de verrouillage que les interventions, pour éviter un blocage mutuel
    await interventions.verrouillerActives(client, idSignalement);
    await changerStatut(client, { idSignalement, nouveauStatut: statut, idAuteur, motif, retour: true });
    await interventions.revenir(client, idSignalement, statut);
    return depot.resume(client, idSignalement);
  });
  expedier(idSignalement);
  return resultat;
};

const TERMINES = ['Resolu', 'Rejete', 'Annule'];
const introuvable = () => new ErreurApi(404, 'SIGNALEMENT_INTROUVABLE', 'Signalement introuvable');

exports.lister = async (filtres) => {
  const lignes = await depot.lister(filtres);
  return {
    page: filtres.page, limite: filtres.limite, total: lignes[0]?.total ?? 0,
    signalements: lignes.map(({ total, ...signalement }) => signalement),
  };
};

exports.fixerPriorite = (id, valeurs, idAuteur) => enTransaction(async (client) => {
  const [signalement] = await depot.verrouiller(client, [id]);
  if (!signalement) throw introuvable();
  if (TERMINES.includes(signalement.statut)) {
    throw new ErreurApi(409, 'STATUT_INCOMPATIBLE', 'Le traitement de ce signalement est terminé');
  }
  const resultat = await depot.fixerPriorite(client, id, valeurs);
  await journaliser(client, {
    idUtilisateur: idAuteur, action: 'Priorité', objet: `Signalement ${id}`,
    details: `gravité ${resultat.gravite}, fréquentation ${resultat.frequentation}`,
  });
  return resultat;
});

// F-18 : chaque doublon, encore « Nouveau », est rejeté avec le motif correspondant (section 3.3)
exports.fusionner = async (idPrincipal, doublons, idAuteur) => {
  const resultat = await enTransaction(async (client) => {
    const signalements = await depot.verrouiller(client, [idPrincipal, ...doublons]);
    if (signalements.length !== doublons.length + 1) throw introuvable();
    const principal = signalements.find((s) => s.id === idPrincipal);
    if (TERMINES.includes(principal.statut)) {
      throw new ErreurApi(409, 'STATUT_INCOMPATIBLE', 'Le signalement principal doit être encore ouvert');
    }
    for (const idSignalement of doublons) {
      await changerStatut(client, {
        idSignalement, nouveauStatut: 'Rejete', idAuteur, motif: `Doublon du signalement n°${idPrincipal}`,
      });
    }
    return { ...(await depot.rattacher(client, idPrincipal, principal.idUtilisateur, doublons)), doublons };
  });
  expedier(...doublons);
  return resultat;
};

exports.ecrire = async (id, texte, idAuteur) => {
  const resultat = await enTransaction(async (client) => {
    const [signalement] = await depot.verrouiller(client, [id]);
    if (!signalement) throw introuvable();
    const envoi = await notifier(client, {
      idUtilisateur: signalement.idUtilisateur, idSignalement: id, message: `À propos de votre signalement n°${id} : ${texte}`,
    });
    await journaliser(client, { idUtilisateur: idAuteur, action: 'Message au citoyen', objet: `Signalement ${id}`, details: texte });
    return envoi;
  });
  expedier(id);
  return resultat;
};
