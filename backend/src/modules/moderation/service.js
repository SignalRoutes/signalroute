const { ErreurApi } = require('../../noyau/erreurs');
const { journaliser } = require('../referentiels/journal');
const { enTransaction } = require('./transaction');
const { changerStatut } = require('./statuts');
const depot = require('./depot');

exports.examiner = (idSignalement, { decision, motif, gravite }, idAuteur) =>
  enTransaction(async (client) => {
    const nouveauStatut = decision === 'valider' ? 'Valide' : 'Rejete';
    await changerStatut(client, { idSignalement, nouveauStatut, idAuteur, motif });
    if (gravite) await depot.fixerGravite(client, idSignalement, gravite);
    return depot.resume(client, idSignalement);
  });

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
exports.fusionner = (idPrincipal, doublons, idAuteur) => enTransaction(async (client) => {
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

exports.ecrire = (id, texte, idAuteur) => enTransaction(async (client) => {
  const [signalement] = await depot.verrouiller(client, [id]);
  if (!signalement) throw introuvable();
  const envoi = await depot.envoyerMessage(client, {
    idUtilisateur: signalement.idUtilisateur, idSignalement: id, message: `À propos de votre signalement n°${id} : ${texte}`,
  });
  await journaliser(client, { idUtilisateur: idAuteur, action: 'Message au citoyen', objet: `Signalement ${id}`, details: texte });
  return envoi;
});
